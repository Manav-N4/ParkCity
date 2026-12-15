// Overstay notifications. Email delivery (Resend) is added with the overstay
// job; until then this only logs, so callers can already fire and forget.
async function notifyOverstayForSession(sessionId) {
  console.log(`[notify] overstay alert created at exit for session ${sessionId}`);
}

module.exports = { notifyOverstayForSession };
