const express = require('express')
const router = express.Router()
const Razorpay = require('razorpay')
const crypto = require('crypto')
const supabase = require('../supabase')
const requireAdmin = require('../middleware/requireAdmin')

const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET,
})

// Converts a rupee amount to integer paise without floating-point error.
// Accepts only a JSON number that is greater than 0 and has at most 2
// decimal places; returns null for anything else (strings, NaN, Infinity,
// exponent forms such as 1e21, 0.001, 0.1 + 0.2, negatives, zero).
function rupeesToPaise(amount) {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return null

  const text = String(amount)
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null

  const [whole, fraction = ''] = text.split('.')
  const paise = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))

  if (!Number.isSafeInteger(paise) || paise <= 0) return null
  return paise
}

// Admin only: creating a payment link acts in ParkCity's name.
router.post('/create-link', requireAdmin, async (req, res) => {
  try {
    const { merchant_id, spot_id, amount } = req.body

    if (!merchant_id || !spot_id || amount === undefined || amount === null || amount === '') {
      return res.status(400).json({ error: 'merchant_id, spot_id, and amount are required' })
    }

    const paise = rupeesToPaise(amount)
    if (paise === null) {
      return res.status(400).json({
        error: 'amount must be a number greater than 0 with at most 2 decimal places',
      })
    }

    const paymentLink = await razorpay.paymentLink.create({
      amount: paise, // razorpay uses paise
      currency: 'INR',
      description: `Park City sponsored slot — spot ${spot_id}`,
      notify: { sms: false, email: false },
      reminder_enable: false,
      notes: { merchant_id, spot_id },
    })

    return res.json({ success: true, payment_link: paymentLink.short_url, payment_link_id: paymentLink.id })
  } catch (error) {
    console.error('payment link error:', error)
    return res.status(500).json({ error: error.message })
  }
})

module.exports = router
module.exports.rupeesToPaise = rupeesToPaise