'use client';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

/** Fired when an API call returns 401; the app shell redirects to /login. */
export const UNAUTHORIZED_EVENT = 'labpal-unauthorized';

export class ApiError extends Error {
  constructor(message: string, public status: number, public fields?: Record<string, string>) {
    super(message);
  }
}

export async function apiFetch<T = unknown>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const res = await fetch(url, {
    ...rest,
    headers: json !== undefined ? { 'content-type': 'application/json', ...rest.headers } : rest.headers,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string; fields?: Record<string, string> };
  if (res.status === 401 && typeof window !== 'undefined' && !url.includes('/auth/')) {
    window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
  }
  if (!res.ok) throw new ApiError(data.error || `Request failed (${res.status})`, res.status, data.fields);
  return data as T;
}

/** Polls a JSON endpoint; pauses while the tab is hidden. `url = null` disables polling. */
export function usePoll<T>(url: string | null, intervalMs: number, initial?: T) {
  const [state, setState] = useState<{ url: string | null; data: T | undefined; error: string | null }>({
    url: initial !== undefined ? url : null,
    data: initial,
    error: null,
  });
  const latest = useRef(url);
  useEffect(() => {
    latest.current = url;
  }, [url]);

  const refresh = useCallback(async () => {
    if (!url) return;
    try {
      const d = await apiFetch<T>(url);
      if (latest.current === url) setState({ url, data: d, error: null });
    } catch (e) {
      if (latest.current === url) setState((s) => ({ ...s, url, error: (e as Error).message }));
    }
  }, [url]);

  const fresh = state.url === url;
  useEffect(() => {
    if (!url) return;
    if (!fresh) void refresh();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, intervalMs);
    const onVis = () => document.visibilityState === 'visible' && void refresh();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
    // `fresh` only matters when the url changes; refresh identity tracks url.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, intervalMs, refresh]);

  const setData = useCallback((d: T) => setState((s) => ({ ...s, data: d })), []);
  return { data: state.data, error: state.error, loading: !!url && !fresh && state.data === undefined, refresh, setData };
}

// One shared client clock. Hooks tick it at their own interval; the snapshot is stable between ticks.
let clockNow = 0;
const readClock = () => (clockNow ||= Date.now());

/**
 * Current time, re-rendering every `intervalMs`. Hydration-safe: the server render and the
 * hydration pass both use `serverNow` (pass the time the server rendered with, e.g. from the
 * page's initial data), then the client switches to its own clock.
 */
export function useNow(intervalMs = 5000, serverNow?: number) {
  const subscribe = useCallback(
    (cb: () => void) => {
      const tick = () => {
        clockNow = Date.now();
        cb();
      };
      tick();
      const t = setInterval(tick, intervalMs);
      return () => clearInterval(t);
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
