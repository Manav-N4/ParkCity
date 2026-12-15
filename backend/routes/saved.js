const express = require('express')
const router = express.Router()
const supabase = require('../supabase')
const { withPhotoLookup } = require('../lib/spotPhotos')
const { loadEnrichment, enrichSpot } = require('../lib/spotEnrichment')

router.post('/toggle', async (req, res) => {
  try {
    const user_id = req.user.id
    const { spot_id, action } = req.body

    if (!spot_id || !action || !['save', 'unsave'].includes(action)) {
      return res.status(400).json({ error: 'spot_id and action (save/unsave) are required' })
    }

    if (action === 'save') {
      const { error } = await supabase
        .from('saved_spots')
        .insert({ user_id, spot_id })

      if (error) {
      console.error('db error:', error)
      throw new Error('Something went wrong')
    }
    } else {
      const { error } = await supabase
        .from('saved_spots')
        .delete()
        .eq('user_id', user_id)
        .eq('spot_id', spot_id)

      if (error) {
      console.error('db error:', error)
      throw new Error('Something went wrong')
    }
    }

    return res.json({ success: true })
  } catch (error) {
    console.error('save toggle error:', error)
    return res.status(500).json({ error: error.message })
  }
})

router.get('/', async (req, res) => {
  try {
    const user_id = req.user.id

    const { data: savedRows, error: savedError } = await supabase
      .from('saved_spots')
      .select('spot_id, saved_at')
      .eq('user_id', user_id)
      .order('saved_at', { ascending: false })

    if (savedError) {
      console.error('db error:', savedError)
      throw new Error('Something went wrong')
    }

    if (!savedRows || savedRows.length === 0) {
      return res.json([])
    }

    const spotIds = savedRows.map((r) => r.spot_id)

    const { data: spots, error: spotsError } = await supabase
      .rpc('get_parking_spots_by_ids', { spot_uuids: spotIds })

    if (spotsError) {
      console.error('db error:', spotsError)
      throw new Error('Something went wrong')
    }

    // Same price / availability / verification as search shows for these
    // spots (real data first, then demo fallbacks in demo mode).
    const list = spots || []
    const ctx = await loadEnrichment(list.map((s) => s.id))
    const now = Date.now()

    return res.json(list.map((spot) => withPhotoLookup(enrichSpot(spot, ctx, now))))
  } catch (error) {
    console.error('saved spots fetch error:', error)
    return res.status(500).json({ error: error.message })
  }
})

module.exports = router