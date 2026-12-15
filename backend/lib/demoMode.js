// Demo mode: realistic, stable placeholder values for spots that have no real
// data yet, so prices and live availability are visible during demos.
//
// Off unless DEMO_MODE is exactly "true". Nothing here writes to the
// database: values are computed per response from the spot id. Real data
// always wins; callers only use these when the real value is missing.

const crypto = require('crypto')

const PRICES = [20, 30, 40, 50, 60, 80, 100] // INR per hour
const BUCKET_MS = 5 * 60 * 1000 // availability shifts every 5 minutes

function isDemoMode() {
  return process.env.DEMO_MODE === 'true'
}

if (isDemoMode()) {
  console.warn(
    'DEMO_MODE is ON: missing prices, availability and verification are filled with demo values.',
  )
}

// Stable 32-bit number for a key and purpose.
function hashOf(key, purpose) {
  const digest = crypto.createHash('sha1').update(`${purpose}:${key}`).digest()
  return digest.readUInt32BE(0)
}

function demoPrice(key) {
  return PRICES[hashOf(key, 'price') % PRICES.length]
}

function demoTotal(key) {
  return 20 + (hashOf(key, 'total') % 21) * 5 // 20..120 slots
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

// Live availability for a spot without a real live_availability row.
// Real active sessions at the spot are subtracted, and the result is always
// within 0..total.
function demoAvailability(key, activeSessions = 0, now = Date.now()) {
  const total = demoTotal(key)
  const bucket = Math.floor(now / BUCKET_MS)
  const alwaysFull = hashOf(key, 'full') % 10 === 0 // about 10% of lots

  let base = 0
  if (!alwaysFull) {
    const phase = (hashOf(key, 'phase') % 1000) / 1000
    // Smooth occupancy between 20% and 90%, one cycle per hour.
    const occupancy = 0.55 + 0.35 * Math.sin(2 * Math.PI * (bucket / 12 + phase))
    base = Math.round(total * (1 - occupancy))
  }

  const active = Number.isFinite(activeSessions) && activeSessions > 0 ? activeSessions : 0

  return {
    available_count: clamp(base - active, 0, total),
    total_count: total,
    availability_updated_at: new Date(bucket * BUCKET_MS).toISOString(),
    availability_status: 'live',
  }
}

// Verification for spots that have no real verification.
function demoTier(key) {
  const roll = hashOf(key, 'tier') % 100
  if (roll < 15) return 'field_verified'
  if (roll < 35) return 'owner_verified'
  return null
}

module.exports = {
  isDemoMode,
  demoPrice,
  demoAvailability,
  demoTier,
  clamp,
}
