export type VerificationTier =
  | "field_verified"
  | "owner_verified"
  | "crowd_verified"
  | "google_raw"
  | "unverified";

export type ParkingSpot = {
  id: string | null;
  google_place_id: string;
  name: string;
  address?: string | null;
  lat: number;
  lng: number;
  price_per_hour: number | null;
  source: string;
  verification_tier?: VerificationTier;
  // JSON lookup endpoint for a fresh Google photo; not an image URL.
  // null means no photo is possible.
  photo_lookup_url?: string | null;
  // Live availability (absent when unknown).
  available_count?: number | null;
  total_count?: number | null;
  availability_status?: AvailabilityStatus;
  availability_updated_at?: string | null;
  // Active offers at this spot, from the existing deals (display only).
  offers?: SpotOffer[];
  // Distance from the searched destination, in metres.
  distance_m?: number;
};

export type AvailabilityStatus = "live" | "stale" | "unconfirmed";

export type SpotOffer = {
  id: string;
  discount_label: string;
  offer_text: string;
  code_prefix: string;
  valid_until: string;
};

// Free-slot text for a spot, or null when availability isn't known.
export function freeSlotsLabel(spot: {
  available_count?: number | null;
  total_count?: number | null;
  availability_status?: AvailabilityStatus;
}): string | null {
  const { available_count: free, total_count: total, availability_status: status } = spot;
  if (status !== "live" && status !== "stale") return null;
  if (typeof free !== "number" || typeof total !== "number" || total <= 0) return null;
  return free > 0 ? `${free} of ${total} free` : "Full";
}
