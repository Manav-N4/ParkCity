// Adds verification, live availability, offers and (in demo mode) fallback
// values to spot results, ranks them, and picks a location-relevant
// sponsored spot. Real database data always takes precedence.

const supabase = require('../supabase')
const { isDemoMode, demoPrice, demoAvailability, demoTier, clamp } = require('./demoMode')

const SOURCE_PRECEDENCE = ['field_verified', 'owner_verified', 'crowd_verified', 'google_raw']

// Same thresholds as get_parking_spot_detail (migration 017).
const LIVE_MS = 30 * 60 * 1000
const STALE_MS = 4 * 60 * 60 * 1000

// Sponsored spots must be this close to the searched destination.
const SPONSORED_RADIUS_M = 2000

// Approved owner-listed spots this close to the searched point are added to
// results. Same radius as the Google Nearby Search we run.
const LISTED_RADIUS_M = 2000

// Ranking adjustments, in metres of distance. Distance stays primary, but a
// verified spot wins unless it is much farther away: field-verified 400 m,
// owner-verified 250 m. Only real verification counts, never demo tiers.
// Largest possible upward boost: 600 m (free slots + field-verified).
const BOOST_FREE_SLOTS_M = -200
const PENALTY_FULL_M = 500
const BOOST_FIELD_VERIFIED_M = -400
const BOOST_OWNER_VERIFIED_M = -250
const VERIFIED_BOOST = {
  field_verified: BOOST_FIELD_VERIFIED_M,
  owner_verified: BOOST_OWNER_VERIFIED_M,
}

// Hidden (not sent to the app) record of the tier that came from real
// attribute rows, so ranking ignores demo-mode tiers.
const REAL_TIER = Symbol('realTier')

const MAX_OFFERS = 2

function availabilityStatus(updatedAt, now = Date.now()) {
  if (!updatedAt) return 'unconfirmed'
  const age = now - new Date(updatedAt).getTime()
  if (age < LIVE_MS) return 'live'
  if (age < STALE_MS) return 'stale'
  return 'unconfirmed'
}

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000
  const toRad = (deg) => (deg * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

function isNum(value) {
  return typeof value === 'number' && Number.isFinite(value)
}

// Best non-suppressed attribute per field, plus the verification tier,
// for each spot. Same precedence rules as resolveAttributes in search.js.
function bestAttributes(rows) {
  const bySpot = new Map()
  for (const row of rows || []) {
    if (row.suppressed) continue
    const rank = SOURCE_PRECEDENCE.indexOf(row.source)
    if (rank === -1) continue
    let spot = bySpot.get(row.spot_id)
    if (!spot) {
      spot = { fields: {}, bestRank: Infinity }
      bySpot.set(row.spot_id, spot)
    }
    const existing = spot.fields[row.field_name]
    if (!existing || rank < existing.rank) {
      spot.fields[row.field_name] = { value: row.value, source: row.source, rank }
    }
    if (rank < spot.bestRank) spot.bestRank = rank
  }
  const result = new Map()
  for (const [spotId, spot] of bySpot) {
    result.set(spotId, {
      fields: spot.fields,
      tier: spot.bestRank === Infinity ? null : SOURCE_PRECEDENCE[spot.bestRank],
    })
  }
  return result
}

function attributePrice(attributes) {
  const raw = attributes?.fields?.price_per_hour?.value
  const price = raw == null ? NaN : Number(raw)
  return Number.isFinite(price) && price >= 0 ? price : null
}

async function fetchAttributes(spotIds) {
  if (spotIds.length === 0) return new Map()
  const { data, error } = await supabase
    .from('parking_spot_attributes')
    .select('spot_id, field_name, value, source, suppressed')
    .in('spot_id', spotIds)
  if (error) throw error
  return bestAttributes(data)
}

async function fetchAvailabilityRows(spotIds) {
  if (spotIds.length === 0) return new Map()
  const { data, error } = await supabase
    .from('live_availability')
    .select('spot_id, available_count, total_count, last_updated_at')
    .in('spot_id', spotIds)
  if (error) throw error
  return new Map((data || []).map((row) => [row.spot_id, row]))
}

async function countActiveSessions(spotIds) {
  if (spotIds.length === 0) return new Map()
  const { data, error } = await supabase
    .from('parking_sessions')
    .select('spot_id')
    .in('spot_id', spotIds)
    .is('checked_out_at', null)
  if (error) throw error
  const counts = new Map()
  for (const row of data || []) {
    counts.set(row.spot_id, (counts.get(row.spot_id) || 0) + 1)
  }
  return counts
}

async function fetchActiveOffers(spotIds, now = new Date()) {
  if (spotIds.length === 0) return new Map()
  const iso = now.toISOString()
  const { data, error } = await supabase
    .from('deals')
    .select('id, offer_text, discount_label, redemption_code_prefix, valid_until, parking_spot_ids')
    .overlaps('parking_spot_ids', spotIds)
    .lte('valid_from', iso)
    .gte('valid_until', iso)
  if (error) throw error
  const bySpot = new Map()
  const sorted = (data || []).slice().sort((a, b) => String(a.valid_until).localeCompare(String(b.valid_until)))
  for (const deal of sorted) {
    for (const spotId of deal.parking_spot_ids || []) {
      if (!spotIds.includes(spotId)) continue
      const list = bySpot.get(spotId) || []
      if (list.length < MAX_OFFERS) {
        list.push({
          id: deal.id,
          discount_label: deal.discount_label,
          offer_text: deal.offer_text,
          code_prefix: deal.redemption_code_prefix,
          valid_until: deal.valid_until,
        })
      }
      bySpot.set(spotId, list)
    }
  }
  return bySpot
}

// Loads everything needed to enrich these spot ids, in parallel.
async function loadEnrichment(spotIds) {
  const ids = [...new Set(spotIds.filter(Boolean))]
  const [attributes, availability, activeSessions, offers] = await Promise.all([
    fetchAttributes(ids),
    fetchAvailabilityRows(ids),
    countActiveSessions(ids),
    fetchActiveOffers(ids),
  ])
  return { attributes, availability, activeSessions, offers }
}

// Returns a copy of the spot with real data first, then demo fallbacks.
function enrichSpot(spot, ctx, now = Date.now()) {
  const id = spot.id || null
  const key = id || spot.google_place_id || spot.name
  const demo = isDemoMode()
  const attrs = id ? ctx.attributes.get(id) : null
  const enriched = { ...spot }

  // Price: column, then the best attribute value, then demo.
  if (enriched.price_per_hour == null) {
    const fromAttributes = attributePrice(attrs)
    if (fromAttributes != null) enriched.price_per_hour = fromAttributes
    else if (demo && key) enriched.price_per_hour = demoPrice(key)
  }

  // Verification: real tier when the spot has attribute rows.
  const realTier = attrs?.tier ?? null
  let tier = realTier
  if (demo && key && (!tier || tier === 'google_raw')) {
    tier = demoTier(key) ?? tier
  }
  if (tier) enriched.verification_tier = tier
  enriched[REAL_TIER] = realTier

  // Availability: real row, else demo (which subtracts real active sessions).
  const row = id ? ctx.availability.get(id) : null
  if (row && isNum(row.available_count) && isNum(row.total_count)) {
    enriched.available_count = clamp(row.available_count, 0, row.total_count)
    enriched.total_count = row.total_count
    enriched.availability_updated_at = row.last_updated_at
    enriched.availability_status = availabilityStatus(row.last_updated_at, now)
  } else if (demo && key) {
    const active = id ? ctx.activeSessions.get(id) || 0 : 0
    Object.assign(enriched, demoAvailability(key, active, now))
  }

  enriched.offers = id ? ctx.offers.get(id) || [] : []
  return enriched
}

// Organic ranking within the searched area.
function rankScore(spot) {
  let score = isNum(spot.distance_m) ? spot.distance_m : Number.MAX_SAFE_INTEGER / 2
  const known = spot.availability_status === 'live' || spot.availability_status === 'stale'
  if (known && isNum(spot.available_count)) {
    score += spot.available_count > 0 ? BOOST_FREE_SLOTS_M : PENALTY_FULL_M
  }
  const tier = REAL_TIER in spot ? spot[REAL_TIER] : spot.verification_tier
  score += VERIFIED_BOOST[tier] || 0
  return score
}

function rankSpots(spots) {
  return spots
    .map((spot, index) => ({ spot, index, score: rankScore(spot) }))
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map((entry) => entry.spot)
}

// Active, paid sponsored spot nearest to the destination, within range.
async function findSponsored(lat, lng, now = new Date()) {
  if (!isNum(lat) || !isNum(lng)) return null
  const iso = now.toISOString()
  const { data: rows, error } = await supabase
    .from('sponsored_spots')
    .select('spot_id')
    .eq('monthly_fee_paid', true)
    .lte('active_from', iso)
    .gte('active_until', iso)
  if (error) throw error
  const spotIds = [...new Set((rows || []).map((r) => r.spot_id).filter(Boolean))]
  if (spotIds.length === 0) return null

  const { data: spots, error: spotsError } = await supabase
    .rpc('get_parking_spots_by_ids', { spot_uuids: spotIds })
  if (spotsError) throw spotsError

  let best = null
  for (const spot of spots || []) {
    if (!isNum(spot.lat) || !isNum(spot.lng)) continue
    const distance = haversineMeters(lat, lng, spot.lat, spot.lng)
    if (distance > SPONSORED_RADIUS_M) continue
    if (!best || distance < best.distance_m) best = { ...spot, distance_m: Math.round(distance) }
  }
  return best
}

// Approved owner-listed spots near the searched point. Search results come
// from Google, so spots created in the app (no google_place_id) would never
// appear otherwise. Read live on every search, never cached, so an approval
// shows up immediately. Pending and rejected listings are never included.
async function fetchListedSpots(lat, lng) {
  if (!isNum(lat) || !isNum(lng)) return []

  const { data: nearby, error: nearbyError } = await supabase.rpc('nearby_parking_spots', {
    user_lng: lng,
    user_lat: lat,
    radius_meters: LISTED_RADIUS_M,
  })
  if (nearbyError) throw nearbyError
  const nearbyIds = [...new Set((nearby || []).map((r) => r.id).filter(Boolean))]
  if (nearbyIds.length === 0) return []

  const { data: approved, error: approvedError } = await supabase
    .from('owner_pending')
    .select('spot_id')
    .in('spot_id', nearbyIds)
    .eq('status', 'approved')
  if (approvedError) throw approvedError
  const approvedIds = [...new Set((approved || []).map((r) => r.spot_id).filter(Boolean))]
  if (approvedIds.length === 0) return []

  const { data: spots, error: spotsError } = await supabase
    .rpc('get_parking_spots_by_ids', { spot_uuids: approvedIds })
  if (spotsError) throw spotsError

  return (spots || [])
    .filter((s) => isNum(s.lat) && isNum(s.lng))
    .map((s) => ({
      id: s.id,
      google_place_id: s.google_place_id ?? null,
      name: s.name,
      address: s.address ?? null,
      lat: s.lat,
      lng: s.lng,
      source: s.source,
      price_per_hour: s.price_per_hour ?? null,
    }))
}

// Adds listed spots that are not already in the Google results.
function mergeListedSpots(spots, listed) {
  const ids = new Set(spots.map((s) => s.id).filter(Boolean))
  const placeIds = new Set(spots.map((s) => s.google_place_id).filter(Boolean))
  const extra = listed.filter((s) => !ids.has(s.id) && !(s.google_place_id && placeIds.has(s.google_place_id)))
  return [...spots, ...extra]
}

// Full search post-processing: add listed spots, enrich, rank, and separate
// the sponsored spot.
async function buildSearchResults(lat, lng, spots) {
  const [sponsoredBase, listed] = await Promise.all([
    findSponsored(lat, lng),
    // A failure here must not break search: log it and show Google results only.
    fetchListedSpots(lat, lng).catch((error) => {
      console.error('listed spots error:', error)
      return []
    }),
  ])
  const list = mergeListedSpots(spots || [], listed).map((spot) => {
    const hasCoords = isNum(spot.lat) && isNum(spot.lng) && isNum(lat) && isNum(lng)
    return hasCoords
      ? { ...spot, distance_m: Math.round(haversineMeters(lat, lng, spot.lat, spot.lng)) }
      : { ...spot }
  })

  const ctx = await loadEnrichment([
    ...list.map((s) => s.id),
    sponsoredBase?.id,
  ])
  const now = Date.now()
  const sponsored = sponsoredBase ? enrichSpot(sponsoredBase, ctx, now) : null

  const organic = list
    .filter((spot) => !sponsored || spot.id !== sponsored.id)
    .map((spot) => enrichSpot(spot, ctx, now))

  return { spots: rankSpots(organic), sponsored }
}

// Price used at checkout: same order as search results show it.
async function resolveCheckoutPrice(spotId, columnPrice) {
  if (columnPrice != null) return Number(columnPrice)
  const attributes = await fetchAttributes([spotId])
  const fromAttributes = attributePrice(attributes.get(spotId))
  if (fromAttributes != null) return fromAttributes
  return isDemoMode() ? demoPrice(spotId) : null
}

module.exports = {
  availabilityStatus,
  haversineMeters,
  bestAttributes,
  attributePrice,
  loadEnrichment,
  enrichSpot,
  rankSpots,
  rankScore,
  findSponsored,
  fetchListedSpots,
  mergeListedSpots,
  buildSearchResults,
  resolveCheckoutPrice,
  countActiveSessions,
  constants: {
    SPONSORED_RADIUS_M,
    LISTED_RADIUS_M,
    BOOST_FREE_SLOTS_M,
    PENALTY_FULL_M,
    BOOST_FIELD_VERIFIED_M,
    BOOST_OWNER_VERIFIED_M,
  },
}
