/**
 * Keyset pagination for newest-first lists ordered by (ts desc, id desc). A cursor names the
 * last row of a page; the next page holds the rows strictly older than it. Stable while new rows
 * arrive, unlike offsets.
 */
export type Cursor = { ts: number; id: number };

export function encodeCursor(c: Cursor): string {
  return `${c.ts}.${c.id}`;
}

export function parseCursor(s: string): Cursor | null {
  const m = /^(\d{1,15})\.(\d{1,15})$/.exec(s);
  if (!m) return null;
  const ts = Number(m[1]);
  const id = Number(m[2]);
  return Number.isSafeInteger(ts) && Number.isSafeInteger(id) ? { ts, id } : null;
}

/** `rows` were fetched with `limit + 1`: trims the extra row and derives the next cursor. */
export function toPage<T>(rows: T[], limit: number, key: (r: T) => Cursor): { items: T[]; next: string | null } {
  const items = rows.slice(0, limit);
  const last = items[items.length - 1];
  return { items, next: rows.length > limit && last ? encodeCursor(key(last)) : null };
}

/** Merges a fresh first page into rows already loaded: newest first, one row per id, fresh wins. */
export function mergeNewest<T extends { id: number }>(fresh: T[], loaded: T[], key: (r: T) => Cursor): T[] {
  const byId = new Map<number, T>();
  for (const r of loaded) byId.set(r.id, r);
  for (const r of fresh) byId.set(r.id, r);
  return [...byId.values()].sort((a, b) => {
    const x = key(a);
    const y = key(b);
    return y.ts - x.ts || y.id - x.id;
  });
}
