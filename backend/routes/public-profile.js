const express = require('express')
const router = express.Router()
const supabase = require('../supabase')
const { createRateLimiter } = require('../lib/limits')

// Profile QR code ("digital parking ticket").
//
// A profile's QR code encodes its opaque public_id (migration 037), never the
// auth user id. These routes only ever return public fields: display name,
// photo and member-since date. Email, phone, address, vehicles, push tokens
// and the user id are never included.
//
// Both routes sit behind requireAuth (index.js): only signed-in ParkCity
// users can look a profile up.

const PUBLIC_ID_PATTERN = /^[0-9a-f]{16}$/
const PUBLIC_COLUMNS = 'public_id, name, avatar_url, created_at, onboarding_completed'

// public_ids are unguessable, but cap lookups so the endpoint can't be used
// for bulk scraping.
const lookupLimiter = createRateLimiter({ limit: 30, windowMs: 60 * 1000 })

function toPublicProfile(row) {
  return {
    public_id: row.public_id,
    name: row.name ?? null,
    avatar_url: row.avatar_url ?? null,
    member_since: row.created_at,
  }
}

function notFound(res) {
  return res.status(404).json({ error: 'Profile not found', code: 'PROFILE_NOT_FOUND' })
}

function serverError(res, label, error) {
  console.error(`${label} error:`, error)
  return res.status(500).json({ error: 'Something went wrong', code: 'INTERNAL_ERROR' })
}

// GET /public-profile/me
// The signed-in user's own public identity, for their QR ticket. Identity
// comes from the verified token, so nobody can fetch another user's ticket.
router.get('/me', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select(PUBLIC_COLUMNS)
      .eq('id', req.user.id)
      .maybeSingle()

    if (error) return serverError(res, 'public profile (me)', error)
    if (!data || !data.public_id) return notFound(res)

    return res.json(toPublicProfile(data))
  } catch (error) {
    return serverError(res, 'public profile (me)', error)
  }
})

// GET /public-profile/:publicId
// Looks up the member behind a scanned QR code.
router.get('/:publicId', async (req, res) => {
  try {
    const publicId = String(req.params.publicId ?? '').toLowerCase()

    if (!PUBLIC_ID_PATTERN.test(publicId)) {
      return res.status(400).json({ error: 'Invalid profile code', code: 'INVALID_PUBLIC_ID' })
    }

    if (!lookupLimiter(req.user.id)) {
      return res.status(429).json({
        error: 'Too many lookups. Please wait a moment and try again.',
        code: 'RATE_LIMITED',
      })
    }

    const { data, error } = await supabase
      .from('profiles')
      .select(PUBLIC_COLUMNS)
      .eq('public_id', publicId)
      .maybeSingle()

    if (error) return serverError(res, 'public profile lookup', error)

    // Deleted accounts have no row (account deletion removes the profile).
    // Unfinished sign-ups aren't shown either.
    if (!data || data.onboarding_completed !== true) return notFound(res)

    return res.json(toPublicProfile(data))
  } catch (error) {
    return serverError(res, 'public profile lookup', error)
  }
})

module.exports = router
