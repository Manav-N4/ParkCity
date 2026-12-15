import { useEffect, useMemo, useState } from 'react';

const SECONDS_PER_HOUR = 3600;

function pad(value: number) {
  return String(value).padStart(2, '0');
}

// mm:ss under an hour, h:mm:ss from one hour on.
export function formatElapsed(totalSeconds: number) {
  const hours = Math.floor(totalSeconds / SECONDS_PER_HOUR);
  const minutes = Math.floor((totalSeconds % SECONDS_PER_HOUR) / 60);
  const seconds = totalSeconds % 60;

  return hours > 0
    ? `${hours}:${pad(minutes)}:${pad(seconds)}`
    : `${pad(minutes)}:${pad(seconds)}`;
}

export function describeElapsed(totalSeconds: number) {
  const hours = Math.floor(totalSeconds / SECONDS_PER_HOUR);
  const minutes = Math.floor((totalSeconds % SECONDS_PER_HOUR) / 60);

  if (hours === 0) {
    return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  }

  return `${hours} hour${hours === 1 ? '' : 's'} ${minutes} minute${minutes === 1 ? '' : 's'}`;
}

/**
 * Seconds since `startedAt`, ticking once a second. Recomputed from the
 * timestamp on every tick, so it stays correct after the app returns from
 * the background. Returns null for a missing or invalid timestamp (and
 * runs no timer then). Future times clamp to 0.
 */
export function useElapsedSeconds(startedAt: string | null | undefined) {
  const startMs = useMemo(() => {
    if (!startedAt) return null;

    const time = new Date(startedAt).getTime();
    return Number.isNaN(time) ? null : time;
  }, [startedAt]);

  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (startMs === null) return;

    setNow(Date.now());

    const interval = setInterval(() => {
      setNow(Date.now());
    }, 1000);

    return () => {
      clearInterval(interval);
    };
  }, [startMs]);

  if (startMs === null) return null;

  return Math.max(0, Math.floor((now - startMs) / 1000));
}
