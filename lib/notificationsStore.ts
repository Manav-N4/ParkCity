import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

// A local, on-device inbox of notifications the app has received or triggered.
// This is NOT a server-side history: it holds what this device has seen
// (foreground notifications, tapped notifications, and reminders we schedule).

export type AppNotification = {
  id: string;
  title: string;
  body: string;
  receivedAt: string; // ISO
  read: boolean;
};

const STORAGE_KEY = 'parkcity.notifications.v1';
const MAX_ITEMS = 100;

let cache: AppNotification[] | null = null;
let loadPromise: Promise<void> | null = null;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

async function ensureLoaded(): Promise<void> {
  if (cache) return;
  if (!loadPromise) {
    loadPromise = (async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        cache = raw ? (JSON.parse(raw) as AppNotification[]) : [];
      } catch {
        cache = [];
      }
    })();
  }
  await loadPromise;
}

async function persist(): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(cache ?? []));
  } catch {
    // Storage is best-effort; the in-memory list still works this session.
  }
}

// Add a notification. Ignores duplicates by id so the same push isn't stored
// twice (received in foreground and then tapped).
export async function addNotification(input: {
  title?: string | null;
  body?: string | null;
  id?: string;
}): Promise<void> {
  await ensureLoaded();

  const id =
    input.id ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  if ((cache ?? []).some((item) => item.id === id)) return;

  const next: AppNotification = {
    id,
    title: (input.title ?? '').trim() || 'Notification',
    body: (input.body ?? '').trim(),
    receivedAt: new Date().toISOString(),
    read: false,
  };

  cache = [next, ...(cache ?? [])].slice(0, MAX_ITEMS);
  emit();
  await persist();
}

export async function removeNotification(id: string): Promise<void> {
  await ensureLoaded();
  cache = (cache ?? []).filter((item) => item.id !== id);
  emit();
  await persist();
}

export async function markAllRead(): Promise<void> {
  await ensureLoaded();
  cache = (cache ?? []).map((item) =>
    item.read ? item : { ...item, read: true },
  );
  emit();
  await persist();
}

export async function clearNotifications(): Promise<void> {
  await ensureLoaded();
  cache = [];
  emit();
  await persist();
}

// Subscribe to the inbox. Returns the list plus the unread count, and keeps
// up to date as notifications arrive or are marked read.
export function useNotifications() {
  const [items, setItems] = useState<AppNotification[]>(cache ?? []);

  useEffect(() => {
    let active = true;

    const update = () => {
      if (active) setItems(cache ? [...cache] : []);
    };

    listeners.add(update);
    void ensureLoaded().then(update);

    return () => {
      active = false;
      listeners.delete(update);
    };
  }, []);

  const unread = items.reduce((count, item) => count + (item.read ? 0 : 1), 0);

  return { items, unread };
}
