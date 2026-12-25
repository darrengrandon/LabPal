'use client';
import { useMemo, useState } from 'react';
import { mergeNewest, type Cursor } from '@/lib/cursor';
import { apiFetch, usePoll } from '../client';

type Older<T> = { url: string | null; rows: T[]; next: string | null | undefined; loading: boolean; error: string | null };

/**
 * A newest-first list: the first page is polled, older pages load on demand ("Show older").
 * Everything loaded is kept and merged by id, so a first page that moves on while older pages are
 * open leaves no gap. Changing `url` (filters) starts over.
 */
export function usePaged<T extends { id: number }, D extends { next: string | null }>(url: string | null, pick: (d: D) => T[], key: (r: T) => Cursor, intervalMs: number, initial?: D) {
  const first = usePoll<D>(url, intervalMs, initial);
  const [older, setOlder] = useState<Older<T>>({ url, rows: [], next: undefined, loading: false, error: null });
  const cur: Older<T> = older.url === url ? older : { url, rows: [], next: undefined, loading: false, error: null };
  const firstRows = useMemo(() => (first.data ? pick(first.data) : []), [first.data, pick]);
  const rows = useMemo(() => (cur.rows.length ? mergeNewest(firstRows, cur.rows, key) : firstRows), [firstRows, cur.rows, key]);
  const next = cur.next !== undefined ? cur.next : (first.data?.next ?? null);

  const loadOlder = async () => {
    if (!url || !next || cur.loading) return;
    setOlder({ ...cur, loading: true, error: null });
    try {
      const d = await apiFetch<D>(`${url}${url.includes('?') ? '&' : '?'}before=${encodeURIComponent(next)}`);
      setOlder((s) => (s.url === url ? { url, rows: mergeNewest(pick(d), rows, key), next: d.next, loading: false, error: null } : s));
    } catch (e) {
      setOlder((s) => ({ ...s, url, loading: false, error: (e as Error).message }));
    }
  };

  /** Applies a local change to a loaded row (e.g. after saving it). */
  const patch = (id: number, fn: (r: T) => T) => {
    if (cur.rows.length) setOlder({ ...cur, rows: cur.rows.map((r) => (r.id === id ? fn(r) : r)) });
  };

  return { rows, next, loadOlder, loadingOlder: cur.loading, olderError: cur.error, error: first.error, loading: first.loading, loaded: first.data !== undefined, refresh: first.refresh, patch };
}
