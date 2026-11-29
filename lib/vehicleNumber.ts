// Vehicle number rules. These mirror the server (backend/routes/user.js):
// uppercase, strip spaces, dots and hyphens, then 4 to 12 letters or digits.
// Pure functions (no React Native imports) so they can be tested directly.

export const VEHICLE_NUMBER_MIN = 4;
export const VEHICLE_NUMBER_MAX = 12;

const VEHICLE_NUMBER_PATTERN = /^[A-Z0-9]{4,12}$/;

// Same as the server: "ka-01 ab.1234" -> "KA01AB1234".
export function normalizeVehicleNumber(value: string) {
  return value.toUpperCase().replace(/[\s.-]/g, '');
}

export function isValidVehicleNumber(value: string) {
  return VEHICLE_NUMBER_PATTERN.test(normalizeVehicleNumber(value));
}

// While typing: uppercase, letters and digits only, capped at the maximum.
export function sanitizeVehicleInput(value: string) {
  return value
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, VEHICLE_NUMBER_MAX);
}

// Display only: a space wherever letters and digits switch,
// "KA01AB1234" -> "KA 01 AB 1234", "22BH1234AA" -> "22 BH 1234 AA".
export function formatVehicleNumber(value: string) {
  return sanitizeVehicleInput(value)
    .replace(/([A-Z])(?=\d)/g, '$1 ')
    .replace(/(\d)(?=[A-Z])/g, '$1 ');
}
