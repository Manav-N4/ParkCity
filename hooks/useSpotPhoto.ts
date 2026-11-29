import { useEffect, useRef, useState } from 'react';

import { getSpotPhoto, type SpotPhoto } from '../lib/api';
import { supabase } from '../lib/supabase';

export type SpotPhotoStatus = 'idle' | 'loading' | 'ready' | 'none' | 'error';

/**
 * Fetches a fresh Google photo for a spot when `enabled` (the card is on
 * screen) and a lookup URL is set.
 *
 * Google's terms forbid storing or caching these photos, so the result lives
 * only in this component's state: no AsyncStorage, no module-level cache.
 * Each call can be billed, so there is no automatic retry, and a finished
 * lookup is kept when `enabled` later turns false (scrolling back does not
 * fetch again). A lookup interrupted before it finished may run again.
 */
export function useSpotPhoto(
  lookupUrl: string | null | undefined,
  enabled: boolean,
  width: 400 | 800 = 400
): { photo: SpotPhoto | null; status: SpotPhotoStatus } {
  const [photo, setPhoto] = useState<SpotPhoto | null>(null);
  const [status, setStatus] = useState<SpotPhotoStatus>('idle');

  // Key of the lookup that already finished (successfully or not).
  const finishedKey = useRef<string | null>(null);
  const key = lookupUrl ? `${lookupUrl}|${width}` : null;

  // A different spot starts over.
  useEffect(() => {
    finishedKey.current = null;
    setPhoto(null);
    setStatus('idle');
  }, [key]);

  useEffect(() => {
    if (!lookupUrl || !key || !enabled || finishedKey.current === key) return;

    const controller = new AbortController();
    let active = true;

    setStatus('loading');

    const load = async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const accessToken = data.session?.access_token;
        if (!active) return;

        if (!accessToken) {
          finishedKey.current = key;
          setStatus('error');
          return;
        }

        const result = await getSpotPhoto(
          lookupUrl,
          accessToken,
          width,
          controller.signal
        );

        if (!active) return;

        finishedKey.current = key;
        setPhoto(result);
        setStatus(result ? 'ready' : 'none');
      } catch {
        if (!active) return;
        finishedKey.current = key;
        setStatus('error');
      }
    };

    void load();

    return () => {
      active = false;
      controller.abort();
    };
  }, [lookupUrl, key, enabled, width]);

  return { photo, status };
}
