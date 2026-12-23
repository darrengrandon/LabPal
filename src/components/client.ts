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

export function useNow(intervalMs = 5000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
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

export function usePrefersReducedMotion() {
  return useSyncExternalStore(subscribeReduced, () => window.matchMedia(reducedQuery).matches, () => false);
}
