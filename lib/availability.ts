import type { AvailabilityStatus } from '../types/parking';

// Shared, display-only helpers for live parking availability.
// These never change data; they only decide how it reads on screen.

type AvailabilityInput = {
  available_count?: number | null;
  total_count?: number | null;
  availability_status?: AvailabilityStatus;
};

export type AvailabilityLevel = 'plenty' | 'low' | 'full';

// A spot is "low" when only a few slots remain, so the UI can warn at a glance.
const LOW_COUNT = 3;
const LOW_RATIO = 0.15;

// Returns the availability level, or null when availability isn't known
// (same visibility rule as freeSlotsLabel, so the two always agree).
export function availabilityLevel(
  spot: AvailabilityInput,
): AvailabilityLevel | null {
  const {
    available_count: free,
    total_count: total,
    availability_status: status,
  } = spot;

  if (status !== 'live' && status !== 'stale') return null;
  if (typeof free !== 'number' || typeof total !== 'number' || total <= 0) {
    return null;
  }

  if (free <= 0) return 'full';
  if (free <= LOW_COUNT || free / total <= LOW_RATIO) return 'low';
  return 'plenty';
}

// Compact label for small cards (Home tickets): "12 free" / "Full".
// The fuller "12 of 40 free" stays on the larger cards and the details screen.
export function shortSlotsLabel(spot: AvailabilityInput): string | null {
  const level = availabilityLevel(spot);
  if (level === null) return null;
  if (level === 'full') return 'Full';
  return `${spot.available_count} free`;
}

// Honest "updated N ago" from the real timestamp, or null when it's missing
// or looks invalid. Falls back gracefully so callers can keep older copy.
export function updatedAgoLabel(
  updatedAt?: string | null,
  now: number = Date.now(),
): string | null {
  if (!updatedAt) return null;

  const then = Date.parse(updatedAt);
  if (Number.isNaN(then)) return null;

  const diffMs = now - then;
  if (diffMs < 0) return 'Updated just now';

  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return 'Updated just now';
  if (minutes < 60) return `Updated ${minutes} min ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Updated ${hours} hr ago`;

  const days = Math.floor(hours / 24);
  return `Updated ${days} day${days === 1 ? '' : 's'} ago`;
}
