const express = require('express')
const router = express.Router()
const supabase = require('../supabase')
const { withPhotoLookup } = require('../lib/spotPhotos')
const spotEnrichment = require('../lib/spotEnrichment')

// Keeps a spot's real live_availability count in step with sessions
// (migration 034). Check-in reserves a slot only if one is free; check-out
// releases it only if this session reserved one, and only once. Spots
// without an availability row are left alone. A failure here must never
// fail the check-in or check-out itself; at worst the count isn't adjusted.
async function syncSlot(fn, sessionId) {
  const { error } = await supabase.rpc(fn, { p_session_id: sessionId })
  if (error) console.error('availability sync error:', error)
}

const GEOFENCE_RADIUS_METERS = 500

function haversineDistance(lat1, lng1, lat2, lng2) {
  const R = 6371000
  const toRad = (deg) => (deg * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

router.post('/checkin', async (req, res) => {
  try {
    const user_id = req.user.id
    const { spot_id, user_lat, user_lng } = req.body

    if (!spot_id || user_lat == null || user_lng == null) {
      return res.status(400).json({ error: 'spot_id, user_lat, and user_lng are required' })
    }

    // get spot coordinates
    const { data: spot, error: spotError } = await supabase
      .rpc('get_parking_spot_detail', { spot_uuid: spot_id })
      .maybeSingle()

    if (spotError || !spot) {
      return res.status(404).json({ error: 'Spot not found' })
    }

    // geofence check
    const distance = haversineDistance(user_lat, user_lng, spot.lat, spot.lng)
    if (distance > GEOFENCE_RADIUS_METERS) {
      return res.status(403).json({ error: `You must be within 500m of the spot to check in. You are ${Math.round(distance)}m away.` })
    }

    // check for existing active session
    const { data: existing, error: existingError } = await supabase
      .from('parking_sessions')
      .select('id')
      .eq('user_id', user_id)
      .is('checked_out_at', null)
      .maybeSingle()

    if (existingError) {
      console.error('db error:', existingError)
      throw new Error('Something went wrong')
    }

    if (existing) {
      return res.status(409).json({ error: 'You already have an active parking session' })
    }

    const { data: session, error: insertError } = await supabase
      .from('parking_sessions')
      .insert({ spot_id, user_id })
      .select('id, checked_in_at')
      .single()

    if (insertError) {
      console.error('db error:', insertError)
      throw new Error('Something went wrong')
    }

    await syncSlot('reserve_session_slot', session.id)

    return res.json({ success: true, session_id: session.id, checked_in_at: session.checked_in_at })
  } catch (error) {
    console.error('checkin error:', error)
    return res.status(500).json({ error: error.message })
  }
})

router.post('/checkout', async (req, res) => {
  try {
    const user_id = req.user.id
    const { session_id } = req.body

    if (!session_id) {
      return res.status(400).json({ error: 'session_id is required' })
    }

    // fetch session
    const { data: session, error: sessionError } = await supabase
      .from('parking_sessions')
      .select('*, parking_spots(price_per_hour)')
      .eq('id', session_id)
      .eq('user_id', user_id)
      .is('checked_out_at', null)
      .maybeSingle()

    if (sessionError) {
      console.error('db error:', sessionError)
      throw new Error('Something went wrong')
    }

    if (!session) {
      return res.status(404).json({ error: 'Active session not found' })
    }

    const checkedOutAt = new Date()
    const checkedInAt = new Date(session.checked_in_at)
    const duration_minutes = Math.round((checkedOutAt - checkedInAt) / 60000)

    // Same price the app shows: column, then attributes, then demo mode.
    // A failed lookup must never block closing the session: fall back to
    // the spot's own price, or no cost.
    const columnPrice = session.parking_spots?.price_per_hour ?? null
    let pricePerHour
    try {
      pricePerHour = await spotEnrichment.resolveCheckoutPrice(session.spot_id, columnPrice)
    } catch (priceError) {
      console.error('checkout price lookup error:', priceError)
      pricePerHour = columnPrice != null ? Number(columnPrice) : null
    }
    // A legitimate free spot (₹0/hr) costs ₹0, not "unknown".
    const estimated_cost =
      pricePerHour != null && Number.isFinite(pricePerHour)
        ? parseFloat(((duration_minutes / 60) * pricePerHour).toFixed(2))
        : null

    // Only an open session can be closed, so a repeated or concurrent
    // checkout can't free a slot twice.
    const { data: closed, error: updateError } = await supabase
      .from('parking_sessions')
      .update({
        checked_out_at: checkedOutAt.toISOString(),
        duration_minutes,
        estimated_cost,
      })
      .eq('id', session_id)
      .is('checked_out_at', null)
      .select('id')

    if (updateError) {
      console.error('db error:', updateError)
      throw new Error('Something went wrong')
    }

    if (!closed || closed.length === 0) {
      return res.status(409).json({ error: 'This session has already ended' })
    }

    await syncSlot('release_session_slot', session_id)

    return res.json({ success: true, duration_minutes, estimated_cost })
  } catch (error) {
    console.error('checkout error:', error)
    return res.status(500).json({ error: error.message })
  }
})

router.get('/history', async (req, res) => {
  try {
    const user_id = req.user.id

    const { data, error } = await supabase
      .from('parking_sessions')
      .select('*, parking_spots(id, name, address, google_place_id)')
      .eq('user_id', user_id)
      .order('checked_in_at', { ascending: false })

    if (error) {
      console.error('db error:', error)
      throw new Error('Something went wrong')
    }

    const history = (data || []).map((session) => ({
      ...session,
      parking_spots: session.parking_spots
        ? withPhotoLookup(session.parking_spots)
        : session.parking_spots,
    }))

    return res.json(history)
  } catch (error) {
    console.error('sessions history error:', error)
    return res.status(500).json({ error: error.message })
  }
})

module.exports = router