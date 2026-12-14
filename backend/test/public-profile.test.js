// Run from the backend folder: node --test test/public-profile.test.js
const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')

// A full profiles row, including private fields that must never leak.
const ROWS = [
  {
    id: 'auth-user-1',
    public_id: 'a1b2c3d4e5f60718',
    name: 'Asha Rao',
    email: 'asha@example.com',
    phone: '+910000000000',
    address: '12 MG Road',
    avatar_url: 'https://cdn.example/avatars/1.jpg',
    created_at: '2026-01-05T10:00:00Z',
    onboarding_completed: true,
  },
  {
    id: 'auth-user-2',
    public_id: 'ffffffffffffffff',
    name: null,
    email: 'half@example.com',
    avatar_url: null,
    created_at: '2026-02-01T10:00:00Z',
    onboarding_completed: false,
  },
]

const queries = []

// Fake Supabase: from(table).select(cols).eq(col, val).maybeSingle()
// returns only the selected columns of the matching row, like PostgREST.
const fakeSupabase = {
  from(table) {
    const q = { table, columns: null, filters: [] }
    queries.push(q)
    const chain = {
      select(columns) { q.columns = columns; return chain },
      eq(column, value) { q.filters.push([column, value]); return chain },
      async maybeSingle() {
        const row = ROWS.find((r) => q.filters.every(([c, v]) => r[c] === v))
        if (!row) return { data: null, error: null }
        const picked = {}
        for (const c of q.columns.split(',').map((s) => s.trim())) picked[c] = row[c]
        return { data: picked, error: null }
      },
    }
    return chain
  },
}

const supabasePath = require.resolve('../supabase')
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fakeSupabase }

const express = require('express')
const router = require('../routes/public-profile')

async function get(path, user = { id: 'auth-user-1', email: 'asha@example.com', user_metadata: {} }) {
  const app = express()
  // Stands in for requireAuth.
  app.use((req, _res, next) => { req.user = user; next() })
  app.use('/public-profile', router)
  const server = http.createServer(app)
  await new Promise((r) => server.listen(0, r))
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`)
    return { status: res.status, body: await res.json() }
  } finally {
    await new Promise((r) => server.close(r))
  }
}

const PRIVATE_KEYS = ['id', 'email', 'phone', 'address', 'onboarding_completed', 'push_token']

function assertPublicOnly(body) {
  assert.deepEqual(Object.keys(body).sort(), ['avatar_url', 'member_since', 'name', 'public_id'])
  for (const key of PRIVATE_KEYS) assert.equal(key in body, false, `leaked ${key}`)
}

test.beforeEach(() => { queries.length = 0 })

test('GET /me returns the caller\'s own public identity only', async () => {
  const { status, body } = await get('/public-profile/me')
  assert.equal(status, 200)
  assertPublicOnly(body)
  assert.equal(body.public_id, 'a1b2c3d4e5f60718')
  assert.equal(body.name, 'Asha Rao')
  // Identity comes from the token, never from input.
  assert.deepEqual(queries[0].filters, [['id', 'auth-user-1']])
})

test('GET /me never selects private columns', async () => {
  await get('/public-profile/me')
  for (const key of ['email', 'phone', 'address', 'push_token']) {
    assert.equal(queries[0].columns.includes(key), false, `selected ${key}`)
  }
})

test('lookup by public_id returns public fields only', async () => {
  const { status, body } = await get('/public-profile/a1b2c3d4e5f60718')
  assert.equal(status, 200)
  assertPublicOnly(body)
  assert.equal(body.member_since, '2026-01-05T10:00:00Z')
})

test('lookup accepts upper-case codes', async () => {
  const { status } = await get('/public-profile/A1B2C3D4E5F60718')
  assert.equal(status, 200)
})

test('unknown or deleted profile is 404', async () => {
  const { status, body } = await get('/public-profile/0000000000000000')
  assert.equal(status, 404)
  assert.equal(body.code, 'PROFILE_NOT_FOUND')
})

test('profile that has not finished onboarding is 404', async () => {
  const { status } = await get('/public-profile/ffffffffffffffff')
  assert.equal(status, 404)
})

test('malformed codes are rejected without a database query', async () => {
  for (const bad of ['abc', 'auth-user-1', 'zzzzzzzzzzzzzzzz', 'a1b2c3d4e5f607189']) {
    const { status, body } = await get(`/public-profile/${bad}`)
    assert.equal(status, 400, bad)
    assert.equal(body.code, 'INVALID_PUBLIC_ID')
  }
  assert.equal(queries.length, 0)
})

test('lookups are rate limited per user', async () => {
  const user = { id: 'rate-limit-user', user_metadata: {} }
  let last
  for (let i = 0; i < 31; i += 1) {
    last = await get('/public-profile/a1b2c3d4e5f60718', user)
  }
  assert.equal(last.status, 429)
  assert.equal(last.body.code, 'RATE_LIMITED')
})
