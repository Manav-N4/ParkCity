// Server-side admin gate. Use after requireAuth (it relies on req.user).
//
// The app hides admin screens using lib/adminAccess.ts, but that is only a
// UI convenience. Routes that must be admin-only enforce it here.
//
// ADMIN_EMAIL must stay identical to ADMIN_EMAIL in lib/adminAccess.ts: the
// same exact, case-sensitive match the app uses. req.user.email comes from
// the verified Supabase JWT (see middleware/auth.js), not from the request
// body or user_metadata, so the caller cannot choose it.

const ADMIN_EMAIL = 'nayakmanav04@gmail.com'

function isAdminEmail(email) {
  return typeof email === 'string' && email === ADMIN_EMAIL
}

function requireAdmin(req, res, next) {
  if (!isAdminEmail(req.user?.email)) {
    return res.status(403).json({ error: 'Admin access required' })
  }
  next()
}

module.exports = requireAdmin
module.exports.isAdminEmail = isAdminEmail
