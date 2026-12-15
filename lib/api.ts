import type {
  AvailabilityStatus,
  SpotOffer,
  VerificationTier,
} from '../types/parking';

export const API_BASE_URL = 'https://pa-9ec9258854bb4f55903fdc7c9c8ff109.ecs.ap-south-1.on.aws';

export type PlaceDetails = {
  lat: number;
  lng: number;
};

export type SavedSpot = {
  id: string;
  name: string;
  address: string | null;
  price_per_hour: number | null;
  google_place_id: string;
  source: string;
  created_at: string;
  lat: number;
  lng: number;
  photo_lookup_url?: string | null;
  // Filled in by the server, same as search results (real data first,
  // demo fallbacks in demo mode). Absent on older servers.
  verification_tier?: VerificationTier;
  available_count?: number | null;
  total_count?: number | null;
  availability_status?: AvailabilityStatus;
  availability_updated_at?: string | null;
  offers?: SpotOffer[];
};

export type SavedSpotAction = 'save' | 'unsave';

export type OwnerListing = {
  spot_id: string;
  views: number;
  navigations: number;
};

export type ListingDetails = {
  id: string;
  name: string;
  address: string | null;
  price_per_hour: number | null;
  google_place_id: string;
  source: string;
  created_at: string;
  lat: number;
  lng: number;
  available_count: number | null;
  total_count: number | null;
  availability_updated_at: string | null;
  availability_status: 'live' | 'stale' | 'unconfirmed';
  average_rating?: number | null;
  rating_count?: number;
  attributes: {
    price_per_hour?: {
      value: string;
      source: string;
    };
  } | null;
  verification_tier: string;
  photo_lookup_url?: string | null;
  amenities: {
    petrol_bunk?: boolean;
    ev_charging?: boolean;
    car_wash?: boolean;
  } | null;
};

export type ReportIssueType =
  | 'wrong_price'
  | 'permanently_closed'
  | 'wrong_location'
  | 'unsafe'
  | 'other';

export type ReportIssuePayload = {
  spot_id: string;
  issue_type: ReportIssueType;
  field_name: 'price_per_hour' | null;
  reported_value: string | null;
  photo_url?: string;
};

// ------------------------------------------
// PARKING SESSIONS
// ------------------------------------------

export type CheckInResponse = {
  success: boolean;
  session_id: string;
  checked_in_at: string;
};

export type CheckOutResponse = {
  success: boolean;
  duration_minutes: number;
  estimated_cost: number | null;
};

export type ParkingHistoryItem = {
  id: string;
  spot_id: string;
  user_id: string;
  checked_in_at: string;
  checked_out_at: string | null;
  duration_minutes: number | null;
  estimated_cost: number | null;
  parking_spots: {
    id?: string;
    name: string;
    address: string | null;
    google_place_id?: string | null;
    photo_lookup_url?: string | null;
  } | null;
};

// ------------------------------------------
// PARKING RATINGS
// ------------------------------------------

export type ParkingRatingPayload = {
  spot_id: string;
  session_id: string;
  rating: number;
  comment?: string | null;
};

export type ParkingRatingResponse = {
  success: boolean;
};

// ------------------------------------------
// SPEND SUMMARY
// ------------------------------------------

export type SpendAreaBreakdown = {
  area: string;
  sessions: number;
  total: number;
};

export type SpendSummary = {
  total_this_month: number;
  sessions_this_month: number;
  total_last_month: number;
  month_over_month_diff: number;
  area_breakdown: SpendAreaBreakdown[];
};

// ------------------------------------------
// SPOT DEALS
// ------------------------------------------

export type SpotDeal = {
  id: string;
  offer_text: string;
  discount_label: string;
  redemption_code_prefix: string;
  valid_until: string;
};

export type RedeemDealResponse = {
  success: boolean;
  redemption_code: string;
};

// ------------------------------------------
// ERROR HANDLING
// ------------------------------------------

async function getErrorMessage(
  response: Response,
  fallback: string
): Promise<string> {
  const responseText = await response.text();

  try {
    const result = responseText ? JSON.parse(responseText) : {};
    return result.error || result.message || fallback;
  } catch {
    return responseText || fallback;
  }
}

// ------------------------------------------
// PARKING SESSIONS
// ------------------------------------------

export async function checkInToSpot(
  accessToken: string,
  spotId: string,
  latitude: number,
  longitude: number
): Promise<CheckInResponse> {
  const response = await fetch(`${API_BASE_URL}/sessions/checkin`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      spot_id: spotId,
      user_lat: latitude,
      user_lng: longitude,
    }),
  });

  if (!response.ok) {
    throw new Error(
      await getErrorMessage(
        response,
        `Check-in failed: ${response.status}`
      )
    );
  }

  const result: CheckInResponse = await response.json();

  if (!result.success || !result.session_id) {
    throw new Error('The server did not confirm your check-in.');
  }

  return result;
}

export async function checkOutFromSpot(
  accessToken: string,
  sessionId: string
): Promise<CheckOutResponse> {
  const response = await fetch(`${API_BASE_URL}/sessions/checkout`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      session_id: sessionId,
    }),
  });

  if (!response.ok) {
    throw new Error(
      await getErrorMessage(
        response,
        `Check-out failed: ${response.status}`
      )
    );
  }

  const result: CheckOutResponse = await response.json();

  if (!result.success) {
    throw new Error('The server did not confirm your check-out.');
  }

  return result;
}

export async function getParkingHistory(
  accessToken: string
): Promise<ParkingHistoryItem[]> {
  const response = await fetch(`${API_BASE_URL}/sessions/history`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!response.ok) {
    throw new Error(
      await getErrorMessage(
        response,
        `Failed to fetch parking history: ${response.status}`
      )
    );
  }

  return response.json();
}

export async function getSpendSummary(
  accessToken: string
): Promise<SpendSummary> {
  const response = await fetch(`${API_BASE_URL}/spend`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!response.ok) {
    throw new Error(
      await getErrorMessage(
        response,
        `Failed to fetch spend summary: ${response.status}`
      )
    );
  }

  return response.json();
}

// ------------------------------------------
// RATING SUBMISSION
// ------------------------------------------

export async function submitParkingRating(
  accessToken: string,
  ratingData: ParkingRatingPayload
): Promise<ParkingRatingResponse> {
  const response = await fetch(`${API_BASE_URL}/ratings`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(ratingData),
  });

  if (!response.ok) {
    throw new Error(
      await getErrorMessage(
        response,
        `Failed to submit rating: ${response.status}`
      )
    );
  }

  const result: ParkingRatingResponse = await response.json();

  if (result.success !== true) {
    throw new Error('The server did not confirm your rating submission.');
  }

  return result;
}

// ------------------------------------------
// REPORTS
// ------------------------------------------

export async function submitReport(
  accessToken: string,
  reportData: ReportIssuePayload
): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/reports`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(reportData),
  });

  const responseText = await response.text();

  let responseBody: {
    success?: boolean;
    error?: string;
  } = {};

  try {
    responseBody = responseText ? JSON.parse(responseText) : {};
  } catch {
    // Handle a non-JSON response below.
  }

  if (!response.ok) {
    if (response.status === 429) {
      throw new Error(
        responseBody.error ||
          'Report limit reached. Try again tomorrow.'
      );
    }

    throw new Error(
      responseBody.error ||
        `Could not submit report. Server returned ${response.status}.`
    );
  }

  if (responseBody.success !== true) {
    throw new Error(
      'The server did not confirm your report submission.'
    );
  }
}

export async function getPlaceDetails(
  placeId: string,
  sessionToken: string
): Promise<PlaceDetails> {
  const response = await fetch(`${API_BASE_URL}/place-details`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      place_id: placeId,
      sessiontoken: sessionToken,
    }),
  });

  if (!response.ok) {
    const errorBody = await response.json();

    throw new Error(
      errorBody.error ||
        `Place details request failed: ${response.status}`
    );
  }

  return response.json();
}

export async function searchNearbyParking(
  lat: number,
  lng: number
): Promise<unknown> {
  const response = await fetch(`${API_BASE_URL}/search`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      lat,
      lng,
    }),
  });

  const responseText = await response.text();

  let result: unknown;

  try {
    result = responseText ? JSON.parse(responseText) : null;
  } catch {
    throw new Error(
      `Parking search returned invalid JSON: ${responseText.slice(0, 300)}`
    );
  }

  if (!response.ok) {
    const errorResult = result as {
      error?: string;
      message?: string;
    } | null;

    throw new Error(
      errorResult?.error ||
        errorResult?.message ||
        `Parking search failed: ${response.status}`
    );
  }

  return result;
}

export async function logNavigation(
  spotId: string
): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/navigation-log`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      spot_id: spotId,
    }),
  });

  if (!response.ok) {
    throw new Error(
      `Navigation log failed: ${response.status}`
    );
  }
}

export async function getOwnerListings(
  accessToken: string
): Promise<OwnerListing[]> {
  const response = await fetch(`${API_BASE_URL}/stats/owner`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!response.ok) {
    throw new Error(
      `Failed to fetch your listings: ${response.status}`
    );
  }

  return response.json();
}

export async function getSpotAvailability(
  spotId: string
): Promise<ListingDetails> {
  const response = await fetch(
    `${API_BASE_URL}/search/${encodeURIComponent(spotId)}`,
    {
      method: 'GET',
    }
  );

  if (!response.ok) {
    throw new Error(
      `Failed to fetch spot details: ${response.status}`
    );
  }

  return response.json();
}

export async function updateSpotAvailability(
  accessToken: string,
  spotId: string,
  availableCount: number,
  totalCount: number
): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/availability/update`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      spot_id: spotId,
      available_count: availableCount,
      total_count: totalCount,
    }),
  });

  if (!response.ok) {
    throw new Error(
      `Failed to update availability: ${response.status}`
    );
  }
}

// ------------------------------------------
// SAVED SPOTS
// ------------------------------------------

export async function getSavedSpots(
  accessToken: string
): Promise<SavedSpot[]> {
  const response = await fetch(`${API_BASE_URL}/saved`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!response.ok) {
    throw new Error(
      `Failed to fetch saved spots: ${response.status}`
    );
  }

  return response.json();
}

export async function toggleSavedSpot(
  accessToken: string,
  spotId: string,
  action: SavedSpotAction
): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/saved/toggle`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      spot_id: spotId,
      action,
    }),
  });

  const responseText = await response.text();

  let result: {
    success?: boolean;
    error?: string;
    message?: string;
  } = {};

  try {
    result = responseText ? JSON.parse(responseText) : {};
  } catch {
    // Response was not JSON.
  }

  if (!response.ok) {
    throw new Error(
      result.error ||
        result.message ||
        `Failed to ${action} spot: ${response.status} - ${responseText}`
    );
  }

  if (result.success !== true) {
    throw new Error(
      result.error ||
        result.message ||
        `The server did not confirm the ${action} action.`
    );
  }
}

// ------------------------------------------
// PARKING REMINDERS
// ------------------------------------------

export async function setParkingReminder(
  accessToken: string,
  sessionId: string,
  reminderMinutesBefore: number
): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/reminders/set`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      session_id: sessionId,
      reminder_minutes_before: reminderMinutesBefore,
    }),
  });

  if (!response.ok) {
    throw new Error(
      await getErrorMessage(
        response,
        `Failed to set parking reminder: ${response.status}`
      )
    );
  }
}

// ------------------------------------------
// DEALS
// ------------------------------------------

export async function getSpotDeals(
  spotId: string,
  accessToken: string
): Promise<SpotDeal[]> {
  const response = await fetch(
    `${API_BASE_URL}/deals/${encodeURIComponent(spotId)}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );

  if (!response.ok) {
    throw new Error(
      await getErrorMessage(
        response,
        `Failed to fetch deals: ${response.status}`
      )
    );
  }

  const result: SpotDeal[] = await response.json();

  if (!Array.isArray(result)) {
    throw new Error('The server returned an invalid deals response.');
  }

  return result;
}

export async function redeemDeal(
  dealId: string,
  spotId: string,
  accessToken: string
): Promise<RedeemDealResponse> {
  const response = await fetch(`${API_BASE_URL}/deals/redeem`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      deal_id: dealId,
      spot_id: spotId,
    }),
  });

  if (!response.ok) {
    throw new Error(
      await getErrorMessage(
        response,
        `Failed to redeem deal: ${response.status}`
      )
    );
  }

  const result: RedeemDealResponse = await response.json();

  if (result.success !== true || !result.redemption_code) {
    throw new Error('The server did not return a valid redemption code.');
  }

  return result;
}

// ------------------------------------------
// USER PROFILE AND ONBOARDING
// ------------------------------------------

export type Vehicle = {
  id: string;
  vehicle_number: string; // normalized, e.g. "KA01AB1234"
  is_primary: boolean;
  created_at: string;
};

export type UserProfile = {
  id: string;
  name: string | null;
  email: string | null;
  address: string | null;
  avatar_url: string | null;
  onboarding_completed: boolean;
  created_at: string;
  vehicles: Vehicle[]; // primary first, then oldest first
};

export type OnboardingPayload = {
  name: string;
  address: string | null;
  vehicles: string[];
};

export async function getUserProfile(
  accessToken: string
): Promise<UserProfile> {
  const response = await fetch(`${API_BASE_URL}/user/profile`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!response.ok) {
    throw new Error(
      await getErrorMessage(
        response,
        `Failed to load profile: ${response.status}`
      )
    );
  }

  return response.json();
}

export async function completeOnboarding(
  accessToken: string,
  payload: OnboardingPayload
): Promise<UserProfile> {
  const response = await fetch(`${API_BASE_URL}/user/onboarding`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(
      await getErrorMessage(
        response,
        `Failed to complete onboarding: ${response.status}`
      )
    );
  }

  return response.json();
}

export type VehicleListResponse = {
  vehicles: Vehicle[];
};

// PATCH /user/profile. Send address null (or "") to clear it.
export async function updateUserProfile(
  accessToken: string,
  updates: { name?: string; address?: string | null }
): Promise<UserProfile> {
  const response = await fetch(`${API_BASE_URL}/user/profile`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(updates),
  });

  if (!response.ok) {
    throw new Error(
      await getErrorMessage(
        response,
        `Failed to update profile: ${response.status}`
      )
    );
  }

  return response.json();
}

export async function addVehicle(
  accessToken: string,
  vehicleNumber: string,
  isPrimary: boolean
): Promise<VehicleListResponse> {
  const response = await fetch(`${API_BASE_URL}/user/vehicles`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      vehicle_number: vehicleNumber,
      is_primary: isPrimary,
    }),
  });

  if (!response.ok) {
    throw new Error(
      await getErrorMessage(
        response,
        `Failed to add vehicle: ${response.status}`
      )
    );
  }

  return response.json();
}

export async function setPrimaryVehicle(
  accessToken: string,
  vehicleId: string
): Promise<VehicleListResponse> {
  const response = await fetch(
    `${API_BASE_URL}/user/vehicles/${encodeURIComponent(vehicleId)}`,
    {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ is_primary: true }),
    }
  );

  if (!response.ok) {
    throw new Error(
      await getErrorMessage(
        response,
        `Failed to update vehicle: ${response.status}`
      )
    );
  }

  return response.json();
}

export async function deleteVehicle(
  accessToken: string,
  vehicleId: string
): Promise<VehicleListResponse> {
  const response = await fetch(
    `${API_BASE_URL}/user/vehicles/${encodeURIComponent(vehicleId)}`,
    {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );

  if (!response.ok) {
    throw new Error(
      await getErrorMessage(
        response,
        `Failed to delete vehicle: ${response.status}`
      )
    );
  }

  return response.json();
}

// ------------------------------------------
// SPOT PHOTOS
// ------------------------------------------
// Google photos must never be stored or cached: results live only in
// component state (see hooks/useSpotPhoto.ts).

export type SpotPhotoAttribution = {
  display_name: string | null;
  uri: string | null; // https link to the author's profile, or null
  photo_uri: string | null; // author avatar, or null
};

export type SpotPhoto = {
  uri: string; // short-lived Google image URL; use immediately, never store
  width_px: number | null;
  height_px: number | null;
  attributions: SpotPhotoAttribution[];
  google_maps_uri: string | null;
  flag_content_uri: string | null;
};

const SPOT_PHOTO_PREFIX = `${API_BASE_URL}/spot-photo/`;

// Fetches a fresh photo for a spot. Returns null for "no photo" and for any
// failure, so callers simply show the placeholder.
export async function getSpotPhoto(
  lookupUrl: string,
  accessToken: string,
  width: 400 | 800,
  signal?: AbortSignal
): Promise<SpotPhoto | null> {
  // Only ever send the login token to our own API.
  if (!lookupUrl.startsWith(SPOT_PHOTO_PREFIX)) {
    return null;
  }

  const url = width === 800 ? `${lookupUrl}?w=800` : lookupUrl;

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      signal,
    });

    if (!response.ok) {
      return null;
    }

    const result = (await response.json()) as { photo?: unknown };
    const photo = result?.photo as SpotPhoto | null | undefined;

    if (!photo || typeof photo.uri !== 'string' || !photo.uri.startsWith('https://')) {
      return null;
    }

    return {
      ...photo,
      attributions: Array.isArray(photo.attributions) ? photo.attributions : [],
    };
  } catch {
    return null;
  }
}

// ------------------------------------------
// PUBLIC PROFILE (profile QR code)
// ------------------------------------------

// Only public fields: never email, phone, address, vehicles or the user id.
export type PublicProfile = {
  public_id: string;
  name: string | null;
  avatar_url: string | null;
  member_since: string;
};

// Carries the HTTP status so screens can tell "not found" from other failures.
export class PublicProfileError extends Error {
  status: number;
  code: string | null;

  constructor(message: string, status: number, code: string | null) {
    super(message);
    this.name = 'PublicProfileError';
    this.status = status;
    this.code = code;
  }
}

async function fetchPublicProfile(
  accessToken: string,
  path: string,
  fallback: string
): Promise<PublicProfile> {
  const response = await fetch(`${API_BASE_URL}/public-profile/${path}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!response.ok) {
    const text = await response.text();
    let message = fallback;
    let code: string | null = null;
    try {
      const body = text ? JSON.parse(text) : {};
      message = body.error || message;
      code = typeof body.code === 'string' ? body.code : null;
    } catch {
      // Not JSON (e.g. a proxy error page); keep the fallback message.
    }
    throw new PublicProfileError(message, response.status, code);
  }

  return response.json();
}

// The signed-in user's own public identity, for their QR ticket.
export function getMyPublicProfile(
  accessToken: string
): Promise<PublicProfile> {
  return fetchPublicProfile(accessToken, 'me', "Couldn't load your ticket.");
}

// The member behind a scanned QR code. publicId must already be validated.
export function getPublicProfile(
  accessToken: string,
  publicId: string
): Promise<PublicProfile> {
  return fetchPublicProfile(
    accessToken,
    encodeURIComponent(publicId),
    "Couldn't load this profile."
  );
}
