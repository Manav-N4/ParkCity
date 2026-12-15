// Run from the backend folder: node --test test/discovery.test.js
// Covers demo mode, search enrichment and ranking, location-aware sponsored
// spots, offers, checkout pricing and availability sync. No network: the
// Supabase client is replaced with a small in-memory fake.
const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')

// ------------------------------------------------------ in-memory supabase
const db = {}
const rpcHandlers = {}
const rpcCalls = []
let failTable = null

function makeQuery(table) {
  const filters = []
  let op = 'select'
  let payload = null
  let returnRows = false
  const q = {
    select() { if (op !== 'select') returnRows = true; return q },
    in(col, vals) { filters.push((r) => vals.includes(r[col])); return q },
    eq(col, val) { filters.push((r) => r[col] === val); return q },
    is(col, val) { filters.push((r) => (r[col] ?? null) === val); return q },
    lte(col, val) { filters.push((r) => r[col] <= val); return q },
    gte(col, val) { filters.push((r) => r[col] >= val); return q },
    overlaps(col, vals) { filters.push((r) => (r[col] || []).some((v) => vals.includes(v))); return q },
    order() { return q },
    update(values) { op = 'update'; payload = values; return q },
    maybeSingle() { return run().then((res) => ({ ...res, data: res.data?.[0] ?? null })) },
    then(resolve, reject) { return run().then(resolve, reject) },
  }
  async function run() {
    if (failTable === table) return { data: null, error: { message: `boom on ${table}` } }
    const rows = (db[table] || []).filter((r) => filters.every((f) => f(r)))
    if (op === 'update') {
      for (const r of rows) Object.assign(r, payload)
      return { data: returnRows ? rows.map((r) => ({ ...r })) : null, error: null }
    }
    return { data: rows.map((r) => ({ ...r })), error: null }
  }
  return q
}

const fakeSupabase = {
  from: (table) => makeQuery(table),
  rpc: (name, params) => {
    rpcCalls.push({ name, params })
    const handler = rpcHandlers[name]
    const result = handler ? handler(params) : { data: null, error: null }
    const promise = Promise.resolve(result)
    promise.maybeSingle = () => promise.then((r) => ({ ...r, data: Array.isArray(r.data) ? r.data[0] ?? null : r.data }))
    return promise
  },
}
const supabasePath = require.resolve('../supabase')
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fakeSupabase }

const demo = require('../lib/demoMode')
const enrich = require('../lib/spotEnrichment')

const DEST = { lat: 12.95, lng: 77.58 }
// About 111 m per 0.001 degrees of latitude.
const north = (meters) => DEST.lat + meters / 111195
const spot = (id, meters, extra = {}) => ({
  id, google_place_id: `g-${id}`, name: `Lot ${id}`, lat: north(meters), lng: DEST.lng,
  source: 'google_raw', price_per_hour: null, ...extra,
})
const iso = (offsetMs) => new Date(Date.now() + offsetMs).toISOString()

function resetDb() {
  for (const k of Object.keys(db)) delete db[k]
  Object.assign(db, {
    parking_spot_attributes: [], live_availability: [], parking_sessions: [],
    deals: [], sponsored_spots: [], parking_spots: [], owner_pending: [],
  })
  for (const k of Object.keys(rpcHandlers)) delete rpcHandlers[k]
  rpcCalls.length = 0
  failTable = null
}

test.beforeEach(() => { resetDb(); delete process.env.DEMO_MODE })

// ------------------------------------------------------------- demo mode
test('demo mode is off unless DEMO_MODE is exactly "true"', () => {
  for (const v of [undefined, '', 'TRUE', 'True', '1', 'yes', 'true ', 'false']) {
    if (v === undefined) delete process.env.DEMO_MODE; else process.env.DEMO_MODE = v
    assert.equal(demo.isDemoMode(), false, String(v))
  }
  process.env.DEMO_MODE = 'true'
  assert.equal(demo.isDemoMode(), true)
})

test('demo values are stable per spot and realistic', () => {
  const prices = new Set([20, 30, 40, 50, 60, 80, 100])
  for (let i = 0; i < 500; i++) {
    const key = `spot-${i}`
    assert.ok(prices.has(demo.demoPrice(key)))
    assert.equal(demo.demoPrice(key), demo.demoPrice(key))
    const now = 1_800_000_000_000
    assert.deepEqual(demo.demoAvailability(key, 0, now), demo.demoAvailability(key, 0, now))
  }
})

test('demo availability never goes below 0 or above capacity, and subtracts real sessions', () => {
  let full = 0
  for (let i = 0; i < 400; i++) {
    const key = `k-${i}`
    for (const active of [0, 1, 3, 10, 50, 500, -5, NaN]) {
      for (const t of [0, 3e5, 9e5, 3.6e6, 7e6]) {
        const a = demo.demoAvailability(key, active, 1_800_000_000_000 + t)
        assert.ok(a.available_count >= 0 && a.available_count <= a.total_count, `${key} ${active}`)
        assert.ok(a.total_count >= 20 && a.total_count <= 120)
        assert.equal(a.availability_status, 'live')
      }
    }
    const base = demo.demoAvailability(key, 0, 1_800_000_000_000)
    const busy = demo.demoAvailability(key, 3, 1_800_000_000_000)
    assert.equal(busy.available_count, Math.max(0, base.available_count - 3))
    if (base.available_count === 0) full++
  }
  assert.ok(full > 10 && full < 120, `about 10% full, got ${full}/400`)
})

// ------------------------------------------------------ enrichment rules
test('with demo mode off, nothing is invented', async () => {
  const ctx = await enrich.loadEnrichment(['a'])
  const out = enrich.enrichSpot(spot('a', 100), ctx)
  assert.equal(out.price_per_hour, null)
  assert.equal(out.available_count, undefined)
  assert.equal(out.verification_tier, undefined)
  assert.deepEqual(out.offers, [])
})

test('real data always wins over demo values', async () => {
  process.env.DEMO_MODE = 'true'
  db.parking_spot_attributes.push(
    { spot_id: 'b', field_name: 'price_per_hour', value: '45', source: 'owner_verified', suppressed: false },
    { spot_id: 'b', field_name: 'price_per_hour', value: '99', source: 'google_raw', suppressed: false },
    { spot_id: 'c', field_name: 'capacity', value: '10', source: 'crowd_verified', suppressed: false },
  )
  db.live_availability.push({ spot_id: 'b', available_count: 7, total_count: 40, last_updated_at: iso(-60e3) })
  const ctx = await enrich.loadEnrichment(['a', 'b', 'c'])

  const a = enrich.enrichSpot(spot('a', 100, { price_per_hour: 35 }), ctx)
  assert.equal(a.price_per_hour, 35, 'column price kept')

  const b = enrich.enrichSpot(spot('b', 100), ctx)
  assert.equal(b.price_per_hour, 45, 'best attribute price, by precedence')
  assert.equal(b.verification_tier, 'owner_verified', 'real tier kept')
  assert.equal(b.available_count, 7, 'real availability row kept')
  assert.equal(b.total_count, 40)
  assert.equal(b.availability_status, 'live')

  const c = enrich.enrichSpot(spot('c', 100), ctx)
  assert.equal(c.verification_tier, 'crowd_verified', 'a real community tier is not replaced by demo')
})

test('suppressed attributes are ignored', async () => {
  db.parking_spot_attributes.push({ spot_id: 'a', field_name: 'price_per_hour', value: '70', source: 'field_verified', suppressed: true })
  const ctx = await enrich.loadEnrichment(['a'])
  const out = enrich.enrichSpot(spot('a', 100), ctx)
  assert.equal(out.price_per_hour, null)
  assert.equal(out.verification_tier, undefined)
})

test('real availability status ages exactly like migration 017', () => {
  const now = Date.now()
  assert.equal(enrich.availabilityStatus(new Date(now - 29 * 60e3).toISOString(), now), 'live')
  assert.equal(enrich.availabilityStatus(new Date(now - 31 * 60e3).toISOString(), now), 'stale')
  assert.equal(enrich.availabilityStatus(new Date(now - 5 * 3600e3).toISOString(), now), 'unconfirmed')
  assert.equal(enrich.availabilityStatus(null, now), 'unconfirmed')
})

test('demo availability subtracts real active sessions at that spot', async () => {
  process.env.DEMO_MODE = 'true'
  for (let i = 0; i < 4; i++) db.parking_sessions.push({ spot_id: 'a', checked_out_at: null })
  db.parking_sessions.push({ spot_id: 'a', checked_out_at: iso(-1000) }) // finished: not counted
  const ctx = await enrich.loadEnrichment(['a'])
  assert.equal(ctx.activeSessions.get('a'), 4)
  const now = Date.now()
  const out = enrich.enrichSpot(spot('a', 100), ctx, now)
  const expected = demo.demoAvailability('a', 4, now)
  assert.equal(out.available_count, expected.available_count)
})

test('offers: only active deals, at most 2, display data only', async () => {
  db.deals.push(
    { id: 'd1', offer_text: 'Use code PARK50', discount_label: '₹50 OFF', redemption_code_prefix: 'PARK50', valid_from: iso(-1e6), valid_until: iso(9e6), parking_spot_ids: ['a'] },
    { id: 'd2', offer_text: 'Ended', discount_label: '25% OFF', redemption_code_prefix: 'OLD', valid_from: iso(-9e6), valid_until: iso(-1e6), parking_spot_ids: ['a'] },
    { id: 'd3', offer_text: 'Later', discount_label: '30% OFF', redemption_code_prefix: 'SOON', valid_from: iso(1e6), valid_until: iso(9e6), parking_spot_ids: ['a'] },
    { id: 'd4', offer_text: '10% off', discount_label: '10% OFF', redemption_code_prefix: 'PARK10', valid_from: iso(-1e6), valid_until: iso(5e6), parking_spot_ids: ['a', 'b'] },
    { id: 'd5', offer_text: 'Third', discount_label: 'X', redemption_code_prefix: 'X', valid_from: iso(-1e6), valid_until: iso(9.5e6), parking_spot_ids: ['a'] },
  )
  const ctx = await enrich.loadEnrichment(['a', 'b'])
  const a = enrich.enrichSpot(spot('a', 100, { price_per_hour: 80 }), ctx)
  assert.deepEqual(a.offers.map((o) => o.id), ['d4', 'd1'], 'active only, soonest-ending first, max 2')
  assert.equal(a.offers[1].code_prefix, 'PARK50')
  assert.equal(a.price_per_hour, 80, 'price is never discounted')
  assert.deepEqual(enrich.enrichSpot(spot('b', 100), ctx).offers.map((o) => o.id), ['d4'])
})

// ---------------------------------------------------------------- ranking
test('ranking: distance stays primary; verified spots win unless much farther away', () => {
  const live = { availability_status: 'live' }
  const rank = (spots) => enrich.rankSpots(spots).map((s) => s.id)

  // Field-verified beats an unverified spot up to 400 m closer...
  assert.deepEqual(rank([
    { id: 'near', distance_m: 100 },
    { id: 'field', distance_m: 450, verification_tier: 'field_verified' },
  ]), ['field', 'near'])
  // ...but not one more than 400 m closer.
  assert.deepEqual(rank([
    { id: 'near', distance_m: 100 },
    { id: 'field', distance_m: 550, verification_tier: 'field_verified' },
  ]), ['near', 'field'])

  // Owner-verified gets a smaller boost (250 m).
  assert.deepEqual(rank([
    { id: 'near', distance_m: 100 },
    { id: 'owner', distance_m: 300, verification_tier: 'owner_verified' },
  ]), ['owner', 'near'])
  assert.deepEqual(rank([
    { id: 'near', distance_m: 100 },
    { id: 'owner', distance_m: 400, verification_tier: 'owner_verified' },
  ]), ['near', 'owner'])

  // Field-verified ranks above owner-verified at the same distance.
  assert.deepEqual(rank([
    { id: 'owner', distance_m: 300, verification_tier: 'owner_verified' },
    { id: 'field', distance_m: 300, verification_tier: 'field_verified' },
  ]), ['field', 'owner'])

  // Crowd-verified and Google data get no boost.
  assert.deepEqual(rank([
    { id: 'near', distance_m: 100 },
    { id: 'crowd', distance_m: 150, verification_tier: 'crowd_verified' },
  ]), ['near', 'crowd'])

  // Free + field-verified (largest boost, 600 m) can't beat a spot more than 600 m closer.
  assert.deepEqual(rank([
    { id: 'near', distance_m: 100 },
    { id: 'boosted', distance_m: 701, verification_tier: 'field_verified', available_count: 5, ...live },
  ]), ['near', 'boosted'])

  // A known-full spot still drops below a free one, verified or not.
  assert.deepEqual(rank([
    { id: 'verified-full', distance_m: 400, verification_tier: 'field_verified', available_count: 0, ...live },
    { id: 'free', distance_m: 420, available_count: 9, ...live },
  ]), ['free', 'verified-full'])

  // Unknown or unconfirmed availability gets no boost or penalty.
  assert.deepEqual(rank([
    { id: 'b', distance_m: 500, available_count: 0, availability_status: 'unconfirmed' },
    { id: 'a', distance_m: 600 },
  ]), ['b', 'a'])

  // Ties keep the original order.
  assert.deepEqual(rank([{ id: 'x', distance_m: 100 }, { id: 'y', distance_m: 100 }]), ['x', 'y'])
})

test('ranking: demo-mode tiers get no verification boost; real tiers do', async () => {
  process.env.DEMO_MODE = 'true'
  // Find a spot id that demo mode marks as verified.
  let demoVerified = null
  for (let i = 0; i < 500 && !demoVerified; i++) {
    const t = demo.demoTier(`demo-${i}`)
    if (t === 'field_verified' || t === 'owner_verified') demoVerified = `demo-${i}`
  }
  assert.ok(demoVerified, 'demo mode produces some verified tiers')
  db.parking_spot_attributes.push(
    { spot_id: 'real', field_name: 'price_per_hour', value: '50', source: 'field_verified', suppressed: false },
  )
  const { spots } = await enrich.buildSearchResults(DEST.lat, DEST.lng, [
    spot('near', 100),
    spot(demoVerified, 300),
    spot('real', 450),
  ])
  const byId = Object.fromEntries(spots.map((s) => [s.id, s]))
  assert.match(byId[demoVerified].verification_tier, /verified/, 'demo tier still shown on the card')
  const order = spots.map((s) => s.id)
  assert.ok(order.indexOf('real') < order.indexOf('near'), 'real field-verified spot is boosted')
  // The demo-verified spot keeps its distance order relative to near (no boost),
  // unless availability moved it; compare with availability removed.
  const plain = spots.map((s) => ({ ...s, availability_status: 'unconfirmed' }))
  const plainOrder = enrich.rankSpots(plain).map((s) => s.id)
  assert.ok(plainOrder.indexOf('near') < plainOrder.indexOf(demoVerified), 'demo tier gives no boost')
  // The hidden tier marker is never sent to the app.
  assert.ok(!('realTier' in JSON.parse(JSON.stringify(byId.real))))
})

// ----------------------------------------------------------- listed spots
function serveNearby(ids) {
  rpcHandlers.nearby_parking_spots = () => ({ data: ids.map((id) => ({ id })), error: null })
}
function addListed(id, meters, status, extra = {}) {
  db.parking_spots.push({ ...spot(id, meters), google_place_id: null, source: 'owner_pending', price_per_hour: null, ...extra })
  db.owner_pending.push({ spot_id: id, status })
}

test('listed spots: only approved ones within range are added, without duplicates', async () => {
  db.owner_pending = []
  serveSpotsByIds()
  addListed('approved', 300, 'approved')
  addListed('pending', 200, 'pending')
  addListed('rejected', 250, 'rejected')
  // A claimed Google spot that is already in the Google results.
  db.parking_spots.push(spot('claimed', 400))
  db.owner_pending.push({ spot_id: 'claimed', status: 'approved' })
  serveNearby(['approved', 'pending', 'rejected', 'claimed'])

  const listed = await enrich.fetchListedSpots(DEST.lat, DEST.lng)
  assert.deepEqual(listed.map((s) => s.id).sort(), ['approved', 'claimed'])
  const call = rpcCalls.find((c) => c.name === 'nearby_parking_spots')
  assert.deepEqual(call.params, { user_lng: DEST.lng, user_lat: DEST.lat, radius_meters: 2000 })

  const { spots } = await enrich.buildSearchResults(DEST.lat, DEST.lng, [spot('g1', 100), spot('claimed', 400)])
  assert.deepEqual(spots.map((s) => s.id).sort(), ['approved', 'claimed', 'g1'])
  assert.equal(spots.filter((s) => s.id === 'claimed').length, 1, 'no duplicate of a spot already in results')
  const approved = spots.find((s) => s.id === 'approved')
  assert.equal(typeof approved.distance_m, 'number')
})

test('listed spots: none nearby, or bad coordinates, adds nothing', async () => {
  db.owner_pending = []
  serveNearby([])
  assert.deepEqual(await enrich.fetchListedSpots(DEST.lat, DEST.lng), [])
  assert.deepEqual(await enrich.fetchListedSpots(undefined, DEST.lng), [])
  assert.ok(!rpcCalls.some((c) => c.name === 'get_parking_spots_by_ids'))
})

test('listed spots: an approved field-verified listing shows with its verified data and ranks up', async () => {
  db.owner_pending = []
  serveSpotsByIds()
  addListed('lot', 450, 'approved')
  serveNearby(['lot'])
  db.parking_spot_attributes.push(
    { spot_id: 'lot', field_name: 'price_per_hour', value: '50', source: 'field_verified', suppressed: false },
    { spot_id: 'lot', field_name: 'price_per_hour', value: '50', source: 'owner_created', suppressed: false },
  )
  const { spots } = await enrich.buildSearchResults(DEST.lat, DEST.lng, [spot('g1', 100)])
  assert.deepEqual(spots.map((s) => s.id), ['lot', 'g1'])
  assert.equal(spots[0].verification_tier, 'field_verified')
  assert.equal(spots[0].price_per_hour, 50)
})

test('listed spots: a lookup failure never breaks search', async () => {
  rpcHandlers.nearby_parking_spots = () => ({ data: null, error: { message: 'rpc down' } })
  const errors = []
  const realError = console.error
  console.error = (...a) => errors.push(a.join(' '))
  try {
    const { spots } = await enrich.buildSearchResults(DEST.lat, DEST.lng, [spot('g1', 100)])
    assert.deepEqual(spots.map((s) => s.id), ['g1'])
  } finally {
    console.error = realError
  }
  assert.ok(errors.some((e) => e.includes('listed spots error')))
})

// -------------------------------------------------------------- sponsored
function addSponsored(id, meters, extra = {}) {
  db.parking_spots.push({ ...spot(id, meters), price_per_hour: 50 })
  db.sponsored_spots.push({ spot_id: id, monthly_fee_paid: true, active_from: iso(-1e6), active_until: iso(9e6), ...extra })
}
function serveSpotsByIds() {
  rpcHandlers.get_parking_spots_by_ids = ({ spot_uuids }) => ({
    data: db.parking_spots.filter((s) => spot_uuids.includes(s.id)), error: null,
  })
}

test('sponsored: nearest active paid spot within 2 km; never a far one', async () => {
  serveSpotsByIds()
  addSponsored('far', 3000)
  addSponsored('near', 1500)
  addSponsored('nearer-unpaid', 200, { monthly_fee_paid: false })
  addSponsored('nearer-expired', 300, { active_until: iso(-1000) })
  addSponsored('closest-future', 100, { active_from: iso(1e6) })
  const chosen = await enrich.findSponsored(DEST.lat, DEST.lng)
  assert.equal(chosen.id, 'near')
  assert.ok(chosen.distance_m <= 2000)

  db.sponsored_spots = db.sponsored_spots.filter((r) => r.spot_id === 'far')
  assert.equal(await enrich.findSponsored(DEST.lat, DEST.lng), null, 'a 3 km sponsored spot is not shown')
})

test('sponsored: several active rows no longer break the search, and no duplicates', async () => {
  process.env.DEMO_MODE = 'true'
  serveSpotsByIds()
  addSponsored('s1', 400)
  addSponsored('s2', 900)
  const results = [spot('s1', 400), spot('o1', 200), spot('o2', 800)]
  const { spots, sponsored } = await enrich.buildSearchResults(DEST.lat, DEST.lng, results)
  assert.equal(sponsored.id, 's1')
  assert.ok(!spots.some((s) => s.id === 's1'), 'sponsored spot not repeated in organic results')
  assert.equal(spots.length, 2)
  assert.equal(typeof sponsored.price_per_hour, 'number', 'sponsored spot is enriched too')
})

// ----------------------------------------------------------------- routes
async function withApp(router, mount, fn, user = { id: 'u1' }) {
  const express = require('express')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => { req.user = user; next() })
  app.use(mount, router)
  const server = http.createServer(app)
  await new Promise((r) => server.listen(0, r))
  const base = `http://127.0.0.1:${server.address().port}${mount}`
  try { return await fn(base) } finally { await new Promise((r) => server.close(r)) }
}

test('POST /search (cached area): enriched, ranked, location-aware sponsored', async () => {
  process.env.DEMO_MODE = 'true'
  serveSpotsByIds()
  addSponsored('sp', 700)
  db.cached_parking_spots = [{
    geohash: require('geohash-kit').encode(DEST.lat, DEST.lng, 6),
    last_fetched_at: iso(-1000),
    cached_spots: [spot('far', 1800), spot('sp', 700), spot('near', 150)],
  }]
  const router = require('../routes/search')
  const body = await withApp(router, '/search', async (base) => {
    const res = await fetch(base, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(DEST) })
    assert.equal(res.status, 200)
    return res.json()
  })
  assert.equal(body.sponsored.id, 'sp')
  assert.deepEqual(body.spots.map((s) => s.id).sort(), ['far', 'near'])
  for (const s of body.spots) {
    assert.equal(typeof s.price_per_hour, 'number')
    assert.ok(s.available_count >= 0 && s.available_count <= s.total_count)
    assert.ok(Array.isArray(s.offers))
    assert.equal(typeof s.distance_m, 'number')
  }
})

test('POST /search (cached area): an approved listing appears and is not written to the cache', async () => {
  db.owner_pending = []
  serveSpotsByIds()
  addListed('mine', 600, 'approved')
  addListed('waiting', 300, 'pending')
  serveNearby(['mine', 'waiting'])
  const cached = [spot('near', 150)]
  db.cached_parking_spots = [{
    geohash: require('geohash-kit').encode(DEST.lat, DEST.lng, 6),
    last_fetched_at: iso(-1000),
    cached_spots: cached,
  }]
  const router = require('../routes/search')
  const body = await withApp(router, '/search', async (base) => {
    const res = await fetch(base, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(DEST) })
    assert.equal(res.status, 200)
    return res.json()
  })
  assert.deepEqual(body.spots.map((s) => s.id).sort(), ['mine', 'near'])
  assert.equal(db.cached_parking_spots[0].cached_spots.length, 1, 'cache still holds only the Google result')
  assert.ok(body.spots.find((s) => s.id === 'mine').photo_lookup_url !== undefined)
})

test('POST /search falls back to plain results if enrichment fails', async () => {
  db.cached_parking_spots = [{
    geohash: require('geohash-kit').encode(DEST.lat, DEST.lng, 6),
    last_fetched_at: iso(-1000),
    cached_spots: [spot('a', 100)],
  }]
  failTable = 'sponsored_spots'
  const router = require('../routes/search')
  const body = await withApp(router, '/search', async (base) => {
    const res = await fetch(base, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(DEST) })
    assert.equal(res.status, 200)
    return res.json()
  })
  assert.equal(body.sponsored, null)
  assert.deepEqual(body.spots.map((s) => s.id), ['a'])
})

test('GET /search/:id: real values untouched without demo mode; filled with it', async () => {
  const detail = {
    id: 'x', name: 'Lot X', lat: north(100), lng: DEST.lng, price_per_hour: null,
    available_count: null, total_count: null, availability_status: 'unconfirmed',
  }
  rpcHandlers.get_parking_spot_detail = () => ({ data: [{ ...detail }], error: null })
  db.parking_spot_amenities_cache = [{ spot_id: 'x', amenities: { petrol_bunk: false }, last_fetched_at: iso(-1000), cache_invalidated_at: null }]
  const router = require('../routes/search')
  const get = () => withApp(router, '/search', async (base) => (await fetch(`${base}/x`)).json())

  let body = await get()
  assert.equal(body.price_per_hour, null)
  assert.equal(body.available_count, null)
  assert.equal(body.verification_tier, 'unverified')

  process.env.DEMO_MODE = 'true'
  body = await get()
  assert.equal(body.price_per_hour, demo.demoPrice('x'))
  assert.ok(body.available_count >= 0 && body.available_count <= body.total_count)
  assert.equal(body.availability_status, 'live')
})

// --------------------------------------------------------------- sessions
// Stateful stand-ins for reserve_session_slot / release_session_slot that
// mirror migration 034 (the real SQL is tested against Postgres separately).
function installSlotFunctions() {
  rpcHandlers.reserve_session_slot = ({ p_session_id }) => {
    const session = db.parking_sessions.find((s) => s.id === p_session_id && s.checked_out_at == null && !s.availability_reserved)
    if (!session) return { data: false, error: null }
    const row = db.live_availability.find((r) => r.spot_id === session.spot_id && r.available_count > 0)
    if (!row) return { data: false, error: null }
    row.available_count -= 1
    session.availability_reserved = true
    return { data: true, error: null }
  }
  rpcHandlers.release_session_slot = ({ p_session_id }) => {
    const session = db.parking_sessions.find((s) => s.id === p_session_id && s.availability_reserved)
    if (!session) return { data: false, error: null }
    session.availability_reserved = false
    const row = db.live_availability.find((r) => r.spot_id === session.spot_id)
    if (row) row.available_count = Math.min(row.total_count, row.available_count + 1)
    return { data: true, error: null }
  }
}

function sessionsFixture({ spotPrice = null, attrPrice = null } = {}) {
  db.parking_sessions.push({
    id: 'sess1', spot_id: 'p1', user_id: 'u1', checked_in_at: iso(-90 * 60e3), checked_out_at: null,
    availability_reserved: false, parking_spots: { price_per_hour: spotPrice },
  })
  if (attrPrice != null) {
    db.parking_spot_attributes.push({ spot_id: 'p1', field_name: 'price_per_hour', value: String(attrPrice), source: 'owner_verified', suppressed: false })
  }
  installSlotFunctions()
}
async function checkout(sessionId = 'sess1', userId = 'u1') {
  const router = require('../routes/sessions')
  return withApp(router, '/sessions', async (base) => {
    const res = await fetch(`${base}/checkout`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ session_id: sessionId }) })
    return { status: res.status, body: await res.json() }
  }, { id: userId })
}

// Real check-in route against the fake: the fake has no insert(), so add one
// that stores the new session like the database would.
async function checkin(spotId, userId) {
  rpcHandlers.get_parking_spot_detail = () => ({ data: [{ id: spotId, lat: DEST.lat, lng: DEST.lng }], error: null })
  const realFrom = fakeSupabase.from
  let counter = db.parking_sessions.length
  fakeSupabase.from = (table) => {
    const q = realFrom(table)
    if (table === 'parking_sessions') {
      q.insert = (row) => ({
        select: () => ({
          single: async () => {
            const created = { id: `new-${++counter}`, checked_in_at: iso(0), checked_out_at: null, availability_reserved: false, parking_spots: { price_per_hour: 40 }, ...row }
            db.parking_sessions.push(created)
            return { data: { id: created.id, checked_in_at: created.checked_in_at }, error: null }
          },
        }),
      })
    }
    return q
  }
  try {
    const router = require('../routes/sessions')
    return await withApp(router, '/sessions', async (base) => {
      const r = await fetch(`${base}/checkin`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ spot_id: spotId, user_lat: DEST.lat, user_lng: DEST.lng }) })
      return { status: r.status, body: await r.json() }
    }, { id: userId })
  } finally {
    fakeSupabase.from = realFrom
  }
}
const slotCalls = (name) => rpcCalls.filter((c) => c.name === name)
const count = (spotId) => db.live_availability.find((r) => r.spot_id === spotId).available_count

test('checkout cost uses the column price when present', async () => {
  sessionsFixture({ spotPrice: 40, attrPrice: 99 })
  const res = await checkout()
  assert.equal(res.status, 200)
  assert.equal(res.body.estimated_cost, 60) // 90 min at ₹40/hr
})

test('checkout cost falls back to the owner attribute price (was null before)', async () => {
  sessionsFixture({ attrPrice: 60 })
  const res = await checkout()
  assert.equal(res.body.estimated_cost, 90)
})

test('checkout cost uses the demo price only in demo mode, otherwise stays null', async () => {
  sessionsFixture()
  assert.equal((await checkout()).body.estimated_cost, null)

  resetDb(); sessionsFixture(); process.env.DEMO_MODE = 'true'
  const price = demo.demoPrice('p1')
  assert.equal((await checkout()).body.estimated_cost, parseFloat((1.5 * price).toFixed(2)))
})

test('check-in reserves by session id; checkout releases it once', async () => {
  installSlotFunctions()
  db.live_availability.push({ spot_id: 'lot', available_count: 5, total_count: 10, last_updated_at: iso(0) })
  const ci = await checkin('lot', 'u1')
  assert.equal(ci.status, 200)
  assert.deepEqual(slotCalls('reserve_session_slot').map((c) => c.params.p_session_id), [ci.body.session_id])
  assert.equal(count('lot'), 4)

  assert.equal((await checkout(ci.body.session_id)).status, 200)
  assert.equal(count('lot'), 5, 'slot returned')
  assert.equal((await checkout(ci.body.session_id)).status, 404, 'already closed')
  assert.equal(count('lot'), 5, 'not returned twice')
  assert.equal(slotCalls('release_session_slot').length, 1)
})

test('drift fix: check-in at a full lot takes nothing, and its checkout returns nothing', async () => {
  installSlotFunctions()
  db.live_availability.push({ spot_id: 'full', available_count: 0, total_count: 8, last_updated_at: iso(0) })
  const ci = await checkin('full', 'u1')
  assert.equal(ci.status, 200, 'check-in itself still works at a full lot')
  assert.equal(count('full'), 0)
  assert.equal(db.parking_sessions.find((s) => s.id === ci.body.session_id).availability_reserved, false)

  assert.equal((await checkout(ci.body.session_id)).status, 200)
  assert.equal(count('full'), 0, 'no phantom slot after checkout')
})

test('drift fix: mixed full and free check-ins keep the count equal to capacity minus held slots', async () => {
  installSlotFunctions()
  db.live_availability.push({ spot_id: 'lot', available_count: 2, total_count: 2, last_updated_at: iso(0) })
  const a = await checkin('lot', 'ua') // takes slot 1
  const b = await checkin('lot', 'ub') // takes slot 2
  const c = await checkin('lot', 'uc') // lot full: takes nothing
  assert.equal(count('lot'), 0)
  assert.equal((await checkout(c.body.session_id, 'uc')).status, 200)
  assert.equal(count('lot'), 0, 'c held nothing')
  assert.equal((await checkout(a.body.session_id, 'ua')).status, 200)
  assert.equal(count('lot'), 1)
  assert.equal((await checkout(b.body.session_id, 'ub')).status, 200)
  assert.equal(count('lot'), 2, 'back to capacity, never above')
})

test('a reservation failure never fails check-in, and then nothing is released', async () => {
  installSlotFunctions()
  db.live_availability.push({ spot_id: 'lot', available_count: 3, total_count: 3, last_updated_at: iso(0) })
  rpcHandlers.reserve_session_slot = () => ({ data: null, error: { message: 'down' } })
  const ci = await checkin('lot', 'u1')
  assert.equal(ci.status, 200)
  assert.equal(ci.body.success, true)
  installSlotFunctions() // release behaves normally
  await checkout(ci.body.session_id)
  assert.equal(count('lot'), 3, 'count untouched: nothing was taken, nothing returned')
})

test('concurrent checkout: the loser gets 409 and returns no slot', async () => {
  sessionsFixture({ spotPrice: 40 })
  db.live_availability.push({ spot_id: 'p1', available_count: 4, total_count: 5, last_updated_at: iso(0) })
  db.parking_sessions[0].availability_reserved = true
  // Another request closes the session (and releases its slot) after this
  // one has read it as open.
  const realFrom = fakeSupabase.from
  fakeSupabase.from = (table) => {
    const q = realFrom(table)
    if (table === 'parking_sessions') {
      const realUpdate = q.update
      q.update = (values) => {
        db.parking_sessions[0].checked_out_at = iso(-1000)
        rpcHandlers.release_session_slot({ p_session_id: 'sess1' })
        return realUpdate(values)
      }
    }
    return q
  }
  try {
    const res = await checkout()
    assert.equal(res.status, 409)
    assert.equal(count('p1'), 5, 'exactly one slot returned in total')
    assert.equal(slotCalls('release_session_slot').length, 0, 'the losing request releases nothing')
  } finally {
    fakeSupabase.from = realFrom
  }
})

test('demo availability follows real sessions: drops on check-in, recovers on checkout', async () => {
  process.env.DEMO_MODE = 'true'
  installSlotFunctions()
  const now = Date.now()
  const before = demo.demoAvailability('demo-lot', 0, now).available_count
  const ci = await checkin('demo-lot', 'u1')
  assert.equal(slotCalls('reserve_session_slot').length, 1)
  assert.equal(db.live_availability.length, 0, 'no availability row written for a demo spot')

  let ctx = await enrich.loadEnrichment(['demo-lot'])
  const during = enrich.enrichSpot(spot('demo-lot', 100), ctx, now).available_count
  assert.equal(during, Math.max(0, before - 1))

  await checkout(ci.body.session_id)
  ctx = await enrich.loadEnrichment(['demo-lot'])
  assert.equal(enrich.enrichSpot(spot('demo-lot', 100), ctx, now).available_count, before)
})

// ------------------------------------------------------- review follow-ups
test('a ₹0/hour spot costs exactly ₹0, not null', async () => {
  sessionsFixture({ spotPrice: 0 })
  const res = await checkout()
  assert.equal(res.status, 200)
  assert.equal(res.body.estimated_cost, 0)
})

test('a failed price lookup never blocks checkout: column price is kept', async () => {
  sessionsFixture({ spotPrice: 40 })
  failTable = 'parking_spot_attributes' // attributes query errors
  db.live_availability.push({ spot_id: 'p1', available_count: 2, total_count: 5, last_updated_at: iso(0) })
  db.parking_sessions[0].availability_reserved = true
  // resolveCheckoutPrice returns the column price before querying, so force
  // the lookup itself to fail to exercise the fallback.
  const enrichment = require('../lib/spotEnrichment')
  const real = enrichment.resolveCheckoutPrice
  enrichment.resolveCheckoutPrice = async () => { throw new Error('lookup down') }
  try {
    const res = await checkout()
    assert.equal(res.status, 200)
    assert.equal(res.body.estimated_cost, 60)
    assert.ok(db.parking_sessions[0].checked_out_at, 'session closed')
    assert.equal(count('p1'), 3, 'slot still released')
  } finally {
    enrichment.resolveCheckoutPrice = real
  }
})

test('a failed price lookup with no column price: cost is null, session still closes', async () => {
  process.env.DEMO_MODE = 'true'
  sessionsFixture() // no column price
  failTable = 'parking_spot_attributes' // the real attributes query fails
  const res = await checkout()
  assert.equal(res.status, 200)
  assert.equal(res.body.estimated_cost, null)
  assert.ok(db.parking_sessions[0].checked_out_at)
})

test('demo spot: details refresh returns the same availability as the search card', async () => {
  process.env.DEMO_MODE = 'true'
  rpcHandlers.get_parking_spot_detail = () => ({
    data: [{ id: 'row-less', name: 'Lot', lat: north(100), lng: DEST.lng, price_per_hour: null, available_count: null, total_count: null, availability_status: 'unconfirmed' }],
    error: null,
  })
  db.parking_spot_amenities_cache = [{ spot_id: 'row-less', amenities: {}, last_fetched_at: iso(-1000), cache_invalidated_at: null }]
  const ctx = await enrich.loadEnrichment(['row-less'])
  const card = enrich.enrichSpot(spot('row-less', 100), ctx)
  const router = require('../routes/search')
  const detail = await withApp(router, '/search', async (base) => (await fetch(`${base}/row-less`)).json())
  assert.equal(detail.available_count, card.available_count)
  assert.equal(detail.total_count, card.total_count)
  assert.equal(detail.availability_status, 'live')
  assert.equal(db.live_availability.length, 0, 'nothing written')
})

test('saved spots carry the same price and availability as the search card', async () => {
  process.env.DEMO_MODE = 'true'
  db.saved_spots = [{ user_id: 'u1', spot_id: 'saved-1', saved_at: iso(-1000) }]
  rpcHandlers.get_parking_spots_by_ids = () => ({
    data: [{ ...spot('saved-1', 100), price_per_hour: null }],
    error: null,
  })
  const ctx = await enrich.loadEnrichment(['saved-1'])
  const card = enrich.enrichSpot({ ...spot('saved-1', 100), price_per_hour: null }, ctx)
  const router = require('../routes/saved')
  const list = await withApp(router, '/saved', async (base) => (await fetch(`${base}/`)).json())
  assert.equal(list.length, 1)
  assert.equal(typeof list[0].price_per_hour, 'number', 'demo price filled in')
  assert.equal(list[0].price_per_hour, card.price_per_hour)
  assert.equal(list[0].available_count, card.available_count)
  assert.equal(list[0].total_count, card.total_count)
  assert.equal(list[0].verification_tier, card.verification_tier)
})
