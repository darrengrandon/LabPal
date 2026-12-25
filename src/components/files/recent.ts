'use client';
import { useSyncExternalStore } from 'react';
import { pushRecentDestination, type RecentDestination } from '@/lib/destinations';

const STORAGE_KEY = 'labpal:recent-upload-dests';
const EMPTY: RecentDestination[] = [];
const listeners = new Set<() => void>();

let cacheRaw: string | null = null;
let cacheParsed: RecentDestination[] = EMPTY;

function parseStored(raw: string | null): RecentDestination[] {
  if (!raw) return EMPTY;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return EMPTY;
    const valid = parsed.filter(
      (item): item is RecentDestination =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as RecentDestination).rootId === 'string' &&
        typeof (item as RecentDestination).rootLabel === 'string' &&
        typeof (item as RecentDestination).dir === 'string' &&
        typeof (item as RecentDestination).usedAt === 'number',
    );
    return valid.length ? valid : EMPTY;
  } catch {
    return EMPTY;
  }
}

function readSnapshot(): RecentDestination[] {
  if (typeof window === 'undefined') return EMPTY;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw !== cacheRaw) {
      cacheRaw = raw;
      cacheParsed = parseStored(raw);
    }
    return cacheParsed;
  } catch {
    return EMPTY;
  }
}

function emit() {
  for (const cb of listeners) cb();
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) {
      cacheRaw = null;
      cb();
    }
  };
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(cb);
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
  };
}

/** Hydration-safe list of recent upload destinations persisted in localStorage. */
export function useRecentDestinations(): RecentDestination[] {
  return useSyncExternalStore(subscribe, readSnapshot, () => EMPTY);
}

/** Records a destination in localStorage (deduped, capped at 6 entries). */
export function recordRecentDestination(entry: Omit<RecentDestination, 'usedAt'>) {
  if (typeof window === 'undefined') return;
  try {
    const next = pushRecentDestination(readSnapshot(), entry);
    const raw = JSON.stringify(next);
    window.localStorage.setItem(STORAGE_KEY, raw);
    cacheRaw = raw;
    cacheParsed = next;
    emit();
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}
