// Vehicle number rules.
//
// Input is normalized like the server (backend/routes/user.js): uppercase,
// strip spaces, dots and hyphens. The app then checks the plate against the
// Indian registration formats, which is stricter than the server's
// "4 to 12 letters or digits".
//
// This checks the FORMAT only. It cannot tell whether a vehicle is really
// registered; that needs a VAHAN lookup through the backend.
//
// Pure functions (no React Native imports) so they can be tested directly.

export const VEHICLE_NUMBER_MIN = 4;
export const VEHICLE_NUMBER_MAX = 12;

// State and union territory codes used on Indian plates, including older
// codes still seen on the road (OR, UA, DD, DN, TS).
const STATE_CODES = new Set([
  'AN', 'AP', 'AR', 'AS', 'BR', 'CG', 'CH', 'DD', 'DL', 'DN', 'GA', 'GJ',
  'HP', 'HR', 'JH', 'JK', 'KA', 'KL', 'LA', 'LD', 'MH', 'ML', 'MN', 'MP',
  'MZ', 'NL', 'OD', 'OR', 'PB', 'PY', 'RJ', 'SK', 'TG', 'TN', 'TR', 'TS',
  'UA', 'UK', 'UP', 'WB',
]);

// Standard plate: state code, district (RTO) number, optional series letters,
// then the number. "KA01AB1234", "DL3CAB1234", "MH12A123".
const STANDARD_PATTERN = /^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{1,4})$/;

// Bharat (BH) series: year, "BH", number, letters. "22BH1234AA".
const BH_PATTERN = /^(\d{2})BH(\d{4})([A-Z]{1,2})$/;

// Same as the server: "ka-01 ab.1234" -> "KA01AB1234".
export function normalizeVehicleNumber(value: string) {
  return value.toUpperCase().replace(/[\s.-]/g, '');
}

export type VehicleNumberCheck =
  | { valid: true }
  | { valid: false; reason: VehicleNumberProblem };

export type VehicleNumberProblem =
  | 'empty'
  | 'tooShort'
  | 'unknownState'
  | 'badDistrict'
  | 'badNumber'
  | 'badFormat';

// Full check with a reason, so the UI can say what's wrong.
export function checkVehicleNumber(value: string): VehicleNumberCheck {
  const plate = normalizeVehicleNumber(value);

  if (plate.length === 0) return { valid: false, reason: 'empty' };
  if (plate.length < 6) return { valid: false, reason: 'tooShort' };

  const bh = BH_PATTERN.exec(plate);
  if (bh) {
    return bh[2] === '0000'
      ? { valid: false, reason: 'badNumber' }
      : { valid: true };
  }

  const standard = STANDARD_PATTERN.exec(plate);
  if (!standard) {
    // Give a more useful reason when the start is clearly wrong.
    const prefix = plate.slice(0, 2);
    if (/^[A-Z]{2}$/.test(prefix) && !STATE_CODES.has(prefix)) {
      return { valid: false, reason: 'unknownState' };
    }
    return { valid: false, reason: 'badFormat' };
  }

  const [, state, district, , number] = standard;

  if (!STATE_CODES.has(state)) return { valid: false, reason: 'unknownState' };
  if (Number(district) === 0) return { valid: false, reason: 'badDistrict' };
  if (Number(number) === 0) return { valid: false, reason: 'badNumber' };

  return { valid: true };
}

export function isValidVehicleNumber(value: string) {
  return checkVehicleNumber(value).valid;
}

// Short, friendly message for a failed check.
export function vehicleNumberMessage(problem: VehicleNumberProblem): string {
  switch (problem) {
    case 'empty':
      return 'Enter your vehicle number.';
    case 'tooShort':
      return 'That number is too short. Example: KA 01 AB 1234.';
    case 'unknownState':
      return 'That state code isn’t valid. It should start like KA, MH or DL.';
    case 'badDistrict':
      return 'Check the district number after the state code.';
    case 'badNumber':
      return 'Check the last digits of the number.';
    case 'badFormat':
    default:
      return 'Enter a valid number, like KA 01 AB 1234 or 22 BH 1234 AA.';
  }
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
