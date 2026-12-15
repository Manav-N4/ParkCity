// Profile QR codes ("digital parking ticket").
//
// A QR code encodes parkcity://profile/<public_id>. public_id is the opaque,
// permanent id from migration 037: 16 lowercase hex characters, never the
// auth user id, so the code stays the same when the name or photo changes.
//
// The scheme is fixed (it's the app's scheme in app.json) rather than built
// with Linking.createURL, which would differ between dev and release builds
// and make the printed code unstable.
//
// Pure functions (no React Native imports) so they can be tested directly.

const PUBLIC_ID_PATTERN = /^[0-9a-f]{16}$/;

const PROFILE_URL_PREFIX = 'parkcity://profile/';

// Accepts "parkcity://profile/<id>", ignoring case, surrounding whitespace,
// a trailing slash and any query string or fragment.
const PROFILE_URL_PATTERN =
  /^parkcity:\/\/profile\/([0-9a-f]{16})\/?(?:[?#].*)?$/i;

export function isValidPublicId(value: unknown): value is string {
  return typeof value === 'string' && PUBLIC_ID_PATTERN.test(value);
}

// The text a member's QR code contains.
export function buildProfileQrValue(publicId: string): string {
  if (!isValidPublicId(publicId)) {
    throw new Error('Invalid public profile id.');
  }
  return `${PROFILE_URL_PREFIX}${publicId}`;
}

// The public_id in a scanned code or deep link, or null if it isn't a
// ParkCity profile code. Anything else (other URLs, the OAuth callback,
// random text) returns null and is never navigated to.
export function parseProfileQrValue(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = PROFILE_URL_PATTERN.exec(value.trim());
  return match ? match[1].toLowerCase() : null;
}

// Display form of the member ID on the ticket: "A1B2 C3D4 E5F6 0718".
export function formatMemberId(publicId: string): string {
  return publicId.toUpperCase().replace(/(.{4})(?=.)/g, '$1 ');
}
