const crypto = require('crypto');

// Hash both sides first so timingSafeEqual always gets equal-length buffers
// and the comparison time doesn't reveal the key's length.
function digest(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest();
}

function hardwareKey(req, res, next) {
  const expected = process.env.HARDWARE_API_KEY;
  const provided = req.get('X-Hardware-Key');

  if (!expected || !provided || !crypto.timingSafeEqual(digest(provided), digest(expected))) {
    return res.status(401).json({ error: 'Invalid or missing X-Hardware-Key' });
  }
  next();
}

module.exports = hardwareKey;
