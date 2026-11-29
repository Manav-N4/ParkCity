// Run from the backend folder: node --test test/payments.test.js
const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')

process.env.RAZORPAY_KEY_ID = 'rzp_test_dummy'
process.env.RAZORPAY_KEY_SECRET = 'dummy_secret'

// Replace Razorpay so no request ever leaves the machine.
const created = []
const razorpayPath = require.resolve('razorpay')
require.cache[razorpayPath] = {
  id: razorpayPath, filename: razorpayPath, loaded: true,
  exports: class FakeRazorpay {
    constructor() {
      this.paymentLink = {
        create: async (payload) => {
          created.push(payload)
          return { short_url: 'https://rzp.io/i/test', id: 'plink_test' }
        },
      }
    }
  },
}

// payments.js requires ../supabase but never uses it in this route.
const supabasePath = require.resolve('../supabase')
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: {} }

const express = require('express')
const router = require('../routes/payments')
const requireAdmin = require('../middleware/requireAdmin')

const ADMIN = 'nayakmanav04@gmail.com'

async function call(user, body) {
  const app = express()
  app.use(express.json())
  // Stands in for requireAuth: sets req.user from the "verified token".
  app.use((req, _res, next) => { if (user) req.user = user; next() })
  app.use('/payments', router)
  const server = http.createServer(app)
  await new Promise((r) => server.listen(0, r))
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/payments/create-link`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    return { status: res.status, body: await res.json() }
  } finally {
    await new Promise((r) => server.close(r))
  }
}

const valid = { merchant_id: 'm1', spot_id: 's1', amount: 500 }
const admin = { id: 'u-admin', email: ADMIN, user_metadata: {} }

test.beforeEach(() => { created.length = 0 })

// -------------------------------------------------------------- admin gate
test('admin gets a payment link', async () => {
  const res = await call(admin, valid)
  assert.equal(res.status, 200)
  assert.deepEqual(res.body, { success: true, payment_link: 'https://rzp.io/i/test', payment_link_id: 'plink_test' })
  assert.equal(created.length, 1)
  assert.equal(created[0].amount, 50000)
  assert.equal(created[0].currency, 'INR')
})

const nonAdmins = {
  'another logged-in user': { id: 'u2', email: 'someone@example.com' },
  'user with no email': { id: 'u3', email: null },
  'user with undefined email': { id: 'u4' },
  'different case of the admin email': { id: 'u5', email: ADMIN.toUpperCase() },
  'admin email with trailing space': { id: 'u6', email: `${ADMIN} ` },
  'admin email only in user_metadata': { id: 'u7', email: 'x@example.com', user_metadata: { email: ADMIN } },
  'no req.user at all': null,
}

for (const [name, user] of Object.entries(nonAdmins)) {
  test(`403 and no Razorpay call for ${name}`, async () => {
    const res = await call(user, valid)
    assert.equal(res.status, 403)
    assert.deepEqual(res.body, { error: 'Admin access required' })
    assert.equal(created.length, 0)
  })
}

test('a body field cannot grant admin', async () => {
  const res = await call({ id: 'u2', email: 'someone@example.com' }, { ...valid, email: ADMIN, is_admin: true })
  assert.equal(res.status, 403)
  assert.equal(created.length, 0)
})

test('the admin check runs before validation, so non-admins learn nothing about the body', async () => {
  const res = await call({ id: 'u2', email: 'someone@example.com' }, {})
  assert.equal(res.status, 403)
})

test('requireAdmin.isAdminEmail is exact and type-safe', () => {
  assert.equal(requireAdmin.isAdminEmail(ADMIN), true)
  for (const v of [null, undefined, '', 'a@b.com', ADMIN.toUpperCase(), [ADMIN], { toString: () => ADMIN }]) {
    assert.equal(requireAdmin.isAdminEmail(v), false)
  }
})

// ----------------------------------------------------------------- amounts
const goodAmounts = [
  [1, 100],
  [500, 50000],
  [19.99, 1999], // 19.99 * 100 is 1998.9999999999998 in floating point
  [0.1, 10],
  [0.01, 1],
  [1.1, 110],
  [4.35, 435], // 4.35 * 100 is 434.99999999999994
  [1234567.89, 123456789],
  [10.5, 1050],
]
for (const [amount, paise] of goodAmounts) {
  test(`amount ${amount} becomes exactly ${paise} paise`, async () => {
    const res = await call(admin, { ...valid, amount })
    assert.equal(res.status, 200)
    assert.equal(created[0].amount, paise)
    assert.ok(Number.isInteger(created[0].amount))
  })
}

const badAmounts = {
  zero: 0,
  'negative': -5,
  'negative with decimals': -0.5,
  'three decimals': 10.123,
  'tiny': 0.001,
  'float sum noise': 0.1 + 0.2,
  'numeric string': '500',
  'string with text': 'abc',
  'boolean': true,
  'array': [500],
  'object': { value: 500 },
  'exponent form': 1e21,
  'tiny exponent': 1e-7,
  'beyond safe integer paise': 90071992547409.93,
}
for (const [name, amount] of Object.entries(badAmounts)) {
  test(`400 and no Razorpay call for amount: ${name}`, async () => {
    const res = await call(admin, { ...valid, amount })
    assert.equal(res.status, 400)
    assert.equal(created.length, 0)
  })
}

test('missing or null amount keeps the original "required" error', async () => {
  for (const body of [{ merchant_id: 'm1', spot_id: 's1' }, { ...valid, amount: null }, { ...valid, amount: '' }]) {
    const res = await call(admin, body)
    assert.equal(res.status, 400)
    assert.equal(res.body.error, 'merchant_id, spot_id, and amount are required')
  }
  assert.equal((await call(admin, { spot_id: 's1', amount: 5 })).status, 400)
  assert.equal((await call(admin, { merchant_id: 'm1', amount: 5 })).status, 400)
  assert.equal(created.length, 0)
})

test('invalid amount message explains the rule', async () => {
  const res = await call(admin, { ...valid, amount: 10.123 })
  assert.equal(res.body.error, 'amount must be a number greater than 0 with at most 2 decimal places')
})

test('rupeesToPaise stays exact across a sweep of two-decimal amounts', () => {
  for (let paise = 1; paise <= 20000; paise++) {
    const amount = Number((paise / 100).toFixed(2))
    assert.equal(router.rupeesToPaise(amount), paise, String(amount))
  }
})
