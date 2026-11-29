// Demo offers and sponsored placements on EXISTING parking spots.
//
// Writes only `deals` and `sponsored_spots` rows with the fixed ids below, so
// it never touches real data. It creates no users, sessions, check-ins,
// spend or earnings. Safe to re-run (upserts by id; dates are refreshed).
//
// Run from the backend folder (needs SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY in .env or the environment):
//   node scripts/demo-seed.js --merchant-email you@example.com
//   node scripts/demo-seed.js --merchant-email you@example.com --dry-run
//   node scripts/demo-seed.js --reset

require('dotenv').config()

const DAY = 24 * 60 * 60 * 1000

// Destinations the demo searches around (same as the Home screen list,
// plus Koramangala), so offers and sponsorship appear in different areas.
const AREAS = {
  lalbagh: { lat: 12.9507, lng: 77.5848 },
  vidhanaSoudha: { lat: 12.9796, lng: 77.5906 },
  airport: { lat: 13.1986, lng: 77.7066 },
  koramangala: { lat: 12.9352, lng: 77.6245 },
}
const SPOTS_PER_AREA = 2
const SEARCH_RADIUS_M = 2000

const id = (n) => `de300000-0000-4000-8000-${String(n).padStart(12, '0')}`

// [id, area, spot index in that area, label, text, code prefix, from (days), until (days)]
const DEALS = [
  [id(1), 'lalbagh', 0, '10% OFF', '10% off your parking at this lot for ParkCity users.', 'PARK10', -1, 30],
  [id(2), 'lalbagh', 1, '₹50 OFF', 'Use code PARK50 for ₹50 off a stay of 2 hours or more.', 'PARK50', -1, 30],
  [id(3), 'vidhanaSoudha', 0, '20% OFF', 'First visit offer: 20% off your first parking here.', 'FIRST20', -1, 21],
  [id(4), 'koramangala', 0, 'Free car wash', 'Free exterior car wash with any stay over 3 hours.', 'WASH', -1, 14],
  [id(5), 'airport', 0, '₹100 OFF', 'Long stay: ₹100 off stays over 6 hours.', 'LONG100', -1, 45],
  [id(6), 'koramangala', 1, '15% OFF', 'Weekend special: 15% off on Saturdays and Sundays.', 'WKND15', -1, 30],
  // Not shown: expired.
  [id(7), 'lalbagh', 0, '25% OFF', 'Festival offer (ended).', 'FEST25', -40, -10],
  [id(8), 'vidhanaSoudha', 0, '₹30 OFF', 'Monsoon offer (ended).', 'RAIN30', -60, -1],
  // Not shown yet: starts in the future.
  [id(9), 'airport', 0, '30% OFF', 'New Year offer (starts later).', 'NY30', 20, 50],
]

// [id, area, spot index]: one sponsored spot in each of two areas.
const SPONSORED = [
  [id(101), 'lalbagh', 1],
  [id(102), 'koramangala', 0],
]

function parseArgs(argv) {
  const args = { reset: false, dryRun: false, merchantEmail: null }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--reset') args.reset = true
    else if (argv[i] === '--dry-run') args.dryRun = true
    else if (argv[i] === '--merchant-email') args.merchantEmail = argv[++i] ?? null
  }
  return args
}

async function findSpots(supabase) {
  const byArea = {}
  for (const [area, { lat, lng }] of Object.entries(AREAS)) {
    const { data, error } = await supabase.rpc('nearby_parking_spots', {
      user_lng: lng,
      user_lat: lat,
      radius_meters: SEARCH_RADIUS_M,
    })
    if (error) throw error
    byArea[area] = (data || []).slice(0, SPOTS_PER_AREA)
  }
  return byArea
}

function buildRows(byArea, merchantId, now = Date.now()) {
  const at = (days) => new Date(now + days * DAY).toISOString()
  const deals = []
  const skipped = []
  for (const [dealId, area, index, label, text, prefix, from, until] of DEALS) {
    const spot = byArea[area]?.[index]
    if (!spot) {
      skipped.push(`${dealId} (${area} #${index + 1}: no spot found)`)
      continue
    }
    deals.push({
      id: dealId,
      merchant_id: merchantId,
      offer_text: text,
      discount_label: label,
      redemption_code_prefix: prefix,
      valid_from: at(from),
      valid_until: at(until),
      parking_spot_ids: [spot.id],
    })
  }
  const sponsored = []
  for (const [rowId, area, index] of SPONSORED) {
    const spot = byArea[area]?.[index]
    if (!spot) {
      skipped.push(`${rowId} (${area} #${index + 1}: no spot found)`)
      continue
    }
    sponsored.push({
      id: rowId,
      spot_id: spot.id,
      merchant_id: merchantId,
      active_from: at(-1),
      active_until: at(30),
      monthly_fee_paid: true,
    })
  }
  return { deals, sponsored, skipped }
}

async function reset(supabase) {
  const dealIds = DEALS.map((d) => d[0])
  const sponsoredIds = SPONSORED.map((s) => s[0])
  const { error: e1 } = await supabase.from('sponsored_spots').delete().in('id', sponsoredIds)
  if (e1) throw e1
  // deal_redemptions for these deals are removed by ON DELETE CASCADE.
  const { error: e2 } = await supabase.from('deals').delete().in('id', dealIds)
  if (e2) throw e2
  console.log(`Removed demo rows: ${dealIds.length} deal ids, ${sponsoredIds.length} sponsored ids (if present).`)
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const supabase = require('../supabase')

  if (args.reset) {
    await reset(supabase)
    return
  }

  if (!args.merchantEmail) {
    throw new Error('Pass --merchant-email <email of an existing ParkCity account> (owner of the demo offers).')
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id')
    .eq('email', args.merchantEmail)
    .maybeSingle()
  if (profileError) throw profileError
  if (!profile) throw new Error(`No ParkCity profile found for ${args.merchantEmail}. Sign in once with that account first.`)

  const byArea = await findSpots(supabase)
  const { deals, sponsored, skipped } = buildRows(byArea, profile.id)

  for (const [area, spots] of Object.entries(byArea)) {
    console.log(`${area}: ${spots.map((s) => s.name).join(' | ') || '(no spots in range)'}`)
  }
  if (skipped.length) console.log(`Skipped (no matching spot): ${skipped.join(', ')}`)

  if (args.dryRun) {
    console.log(JSON.stringify({ deals, sponsored }, null, 2))
    return
  }

  if (deals.length) {
    const { error } = await supabase.from('deals').upsert(deals, { onConflict: 'id' })
    if (error) throw error
  }
  if (sponsored.length) {
    const { error } = await supabase.from('sponsored_spots').upsert(sponsored, { onConflict: 'id' })
    if (error) throw error
  }
  console.log(`Upserted ${deals.length} deals and ${sponsored.length} sponsored placements.`)
}

if (require.main === module) {
  main().catch((error) => {
    console.error('demo-seed failed:', error.message || error)
    process.exit(1)
  })
}

module.exports = { DEALS, SPONSORED, AREAS, buildRows, parseArgs }
