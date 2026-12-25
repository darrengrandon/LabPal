'use client';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

/** Fired when an API call returns 401; the app shell redirects to /login. */
export const UNAUTHORIZED_EVENT = 'labpal-unauthorized';

export class ApiError extends Error {
  constructor(message: string, public status: number, public fields?: Record<string, string>) {
    super(message);
  }
}

type CacheEntry = { raw: string; data: unknown; at: number };
const GET_CACHE_MAX = 64;
const inflightGet = new Map<string, Promise<CacheEntry>>();
const getCache = new Map<string, CacheEntry>();

function setCachedGet(url: string, entry: CacheEntry) {
  if (getCache.has(url)) getCache.delete(url);
  getCache.set(url, entry);
  while (getCache.size > GET_CACHE_MAX) {
    const oldest = getCache.keys().next().value;
    if (oldest === undefined) break;
    getCache.delete(oldest);
  }
}

/** Clears cached GET responses (all, or those whose URL starts with `prefix`). */
export function invalidateGetCache(prefix?: string) {
  if (!prefix) {
    getCache.clear();
    return;
  }
  for (const k of getCache.keys()) {
    if (k.startsWith(prefix)) getCache.delete(k);
  }
}

async function fetchJsonWithRaw<T>(url: string, init?: RequestInit & { json?: unknown }): Promise<{ raw: string; data: T }> {
  const { json, ...rest } = init ?? {};
  const method = (rest.method ?? 'GET').toUpperCase();
  const isPlainGet = method === 'GET' && !rest.body && json === undefined && !rest.signal;

  if (isPlainGet) {
    const existing = inflightGet.get(url);
    if (existing) return existing as Promise<{ raw: string; data: T }>;
  }

  const run = async (): Promise<CacheEntry> => {
    const res = await fetch(url, {
      ...rest,
      headers: json !== undefined ? { 'content-type': 'application/json', ...rest.headers } : rest.headers,
      body: json !== undefined ? JSON.stringify(json) : rest.body,
    });
    const raw = await res.text();
    let parsed: unknown = {};
    if (raw) {
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = {};
      }
    }
    const errObj = parsed as { error?: string; fields?: Record<string, string> };
    if (res.status === 401 && typeof window !== 'undefined' && !url.includes('/auth/')) {
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    }
    if (!res.ok) throw new ApiError(errObj.error || `Request failed (${res.status})`, res.status, errObj.fields);
    const entry: CacheEntry = { raw, data: parsed, at: Date.now() };
    if (isPlainGet) setCachedGet(url, entry);
    else if (method !== 'GET' && method !== 'HEAD') invalidateGetCache();
    return entry;
  };

  if (!isPlainGet) {
    return (await run()) as { raw: string; data: T };
  }

  const promise = run().finally(() => {
    if (inflightGet.get(url) === promise) inflightGet.delete(url);
  });
  inflightGet.set(url, promise);
  return (await promise) as { raw: string; data: T };
}

export async function apiFetch<T = unknown>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  return (await fetchJsonWithRaw<T>(url, init)).data;
}

/**
 * Polls a JSON endpoint with deduplication, warm GET cache seeding, raw-payload bail-out
 * (zero wasted re-renders when unchanged), error backoff, and pause while the tab is hidden.
 * `url = null` disables polling.
 */
export function usePoll<T>(url: string | null, intervalMs: number, initial?: T) {
  const [state, setState] = useState<{ url: string | null; data: T | undefined; error: string | null }>(() => {
    if (initial !== undefined) return { url, data: initial, error: null };
    if (url) {
      const hit = getCache.get(url);
      if (hit && Date.now() - hit.at < intervalMs) {
        return { url, data: hit.data as T, error: null };
      }
    }
    return { url: null, data: undefined, error: null };
  });
  const latest = useRef(url);
  const lastRawRef = useRef<{ url: string | null; raw: string | null }>({
    url: initial !== undefined ? url : null,
    raw: initial !== undefined ? JSON.stringify(initial) : null,
  });
  const lastFetchAtRef = useRef<number>(0);
  const failuresRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    latest.current = url;
  }, [url]);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const refresh = useCallback(async () => {
    if (!url) return;
    lastFetchAtRef.current = Date.now();
    try {
      const { raw, data: d } = await fetchJsonWithRaw<T>(url);
      if (latest.current !== url) return;
      failuresRef.current = 0;
      const unchanged = lastRawRef.current.url === url && lastRawRef.current.raw === raw;
      lastRawRef.current = { url, raw };
      if (!unchanged) {
        setState({ url, data: d, error: null });
      } else {
        setState((s) => (s.url === url && s.error === null ? s : { url, data: s.data ?? d, error: null }));
      }
    } catch (e) {
      if (latest.current !== url) return;
      failuresRef.current++;
      const msg = (e as Error).message;
      setState((s) => (s.url === url && s.error === msg ? s : { ...s, url, error: msg }));
    }
  }, [url]);

  const fresh = state.url === url;
  useEffect(() => {
    if (!url) return;
    let alive = true;
    const nextDelay = () => {
      const f = failuresRef.current;
      return f > 0 ? Math.min(intervalMs * 2 ** Math.min(f, 3), 60_000) : intervalMs;
    };
    const schedule = (ms: number) => {
      clearTimer();
      if (!alive || document.visibilityState !== 'visible') return;
      timerRef.current = setTimeout(() => {
        if (!alive || document.visibilityState !== 'visible') return;
        void refresh().finally(() => {
          if (alive) schedule(nextDelay());
        });
      }, ms);
    };

    const cached = !fresh ? getCache.get(url) : undefined;
    if (!fresh && cached && Date.now() - cached.at < intervalMs) {
      lastRawRef.current = { url, raw: cached.raw };
      lastFetchAtRef.current = cached.at;
      const remaining = Math.max(0, intervalMs - (Date.now() - cached.at));
      queueMicrotask(() => {
        if (!alive || latest.current !== url) return;
        setState({ url, data: cached.data as T, error: null });
      });
      schedule(remaining);
    } else if (!fresh) {
      if (document.visibilityState === 'visible') {
        schedule(0);
      }
    } else {
      lastFetchAtRef.current = Date.now();
      schedule(intervalMs);
    }

    const onVis = () => {
      if (document.visibilityState === 'hidden') {
        clearTimer();
        return;
      }
      const elapsed = Date.now() - lastFetchAtRef.current;
      const minGap = Math.min(intervalMs, 3000);
      if (elapsed >= minGap) {
        void refresh().finally(() => {
          if (alive) schedule(nextDelay());
        });
      } else {
        schedule(Math.max(250, intervalMs - elapsed));
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      alive = false;
      clearTimer();
      document.removeEventListener('visibilitychange', onVis);
    };
    // `fresh` only matters when the url changes; refresh identity tracks url.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, intervalMs, refresh, clearTimer]);

  const setData = useCallback(
    (d: T) => {
      lastRawRef.current = { url, raw: null };
      setState((s) => ({ ...s, url, data: d, error: null }));
    },
    [url],
  );
  return { data: state.data, error: state.error, loading: !!url && !fresh && state.data === undefined, refresh, setData };
}

// One shared client clock. Hooks tick it at their own interval; the snapshot is stable between ticks.
let clockNow = 0;
const readClock = () => (clockNow ||= Date.now());

/**
 * Current time, re-rendering every `intervalMs`. Pauses while the tab is hidden. Hydration-safe:
 * the server render and the hydration pass both use `serverNow` (pass the time the server rendered
 * with, e.g. from the page's initial data), then the client switches to its own clock.
 */
export function useNow(intervalMs = 5000, serverNow?: number) {
  const subscribe = useCallback(
    (cb: () => void) => {
      let timer: ReturnType<typeof setInterval> | null = null;
      const tick = () => {
        clockNow = Date.now();
        cb();
      };
      const start = () => {
        if (timer !== null || document.visibilityState !== 'visible') return;
        timer = setInterval(tick, intervalMs);
      };
      const stop = () => {
        if (timer !== null) {
          clearInterval(timer);
          timer = null;
        }
      };
      const onVis = () => {
        if (document.visibilityState === 'visible') {
          tick();
          start();
        } else {
          stop();
        }
      };
      tick();
      start();
      document.addEventListener('visibilitychange', onVis);
      return () => {
        stop();
        document.removeEventListener('visibilitychange', onVis);
      };
    },
    [intervalMs],
  );
  return useSyncExternalStore(subscribe, readClock, () => serverNow ?? Date.now());
}

const noSubscribe = () => () => {};
/** False during the server render and the hydration pass, true afterwards. */
export function useHydrated() {
  return useSyncExternalStore(noSubscribe, () => true, () => false);
}

function subscribeMedia(query: string) {
  return (cb: () => void) => {
    const mq = window.matchMedia(query);
    mq.addEventListener('change', cb);
    return () => mq.removeEventListener('change', cb);
  };
}
const reducedQuery = '(prefers-reduced-motion: reduce)';
const subscribeReduced = subscribeMedia(reducedQuery);

const phoneQuery = '(max-width: 767px)';
function subscribePhone(cb: () => void) {
  const mq = window.matchMedia(phoneQuery);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
}
/** Phone layout (bottom sheets instead of side drawers). Server snapshot: desktop. */
export function useIsPhone() {
  return useSyncExternalStore(subscribePhone, () => window.matchMedia(phoneQuery).matches, () => false);
}

export function usePrefersReducedMotion() {
  return useSyncExternalStore(subscribeReduced, () => window.matchMedia(reducedQuery).matches, () => false);
}

/**
 * Signs out and loads /login as a new document: the client router cache, which holds pages
 * rendered while signed in, goes with the old one, and the login page arrives complete (a soft
 * navigation plus refresh left it without a <title> for a few frames).
 */
export async function signOut() {
  await fetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
  window.location.replace('/login');
}

function fallbackCopy(text: string): boolean {
  if (typeof document === 'undefined') return false;
  const prev = document.getSelection?.();
  const prevRange = prev && prev.rangeCount > 0 ? prev.getRangeAt(0) : null;
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.top = '-9999px';
  area.style.left = '-9999px';
  area.style.opacity = '0';
  document.body.appendChild(area);
  let ok = false;
  try {
    area.focus({ preventScroll: true });
    area.select();
    area.setSelectionRange(0, text.length);
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  } finally {
    document.body.removeChild(area);
    if (prev && prevRange) {
      try {
        prev.removeAllRanges();
        prev.addRange(prevRange);
      } catch {}
    }
  }
  return ok;
}

/** Copy to the clipboard with an execCommand fallback for plain http:// LAN URLs. */
export function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = useCallback(async (text: string, what: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        setCopied(`${what} copied.`);
        return;
      } catch {
        // Fall through to execCommand fallback (e.g. insecure LAN origins).
      }
    }
    if (fallbackCopy(text)) {
      setCopied(`${what} copied.`);
    } else {
      setCopied('Copy failed: select the text manually.');
    }
  }, []);
  return { copied, copy };
}
