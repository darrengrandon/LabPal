import { describe, expect, it } from 'vitest';
import { encodeCursor, mergeNewest, parseCursor, toPage } from '@/lib/cursor';

const key = (r: { ts: number; id: number }) => r;

describe('cursor pagination', () => {
  it('round-trips and rejects anything else', () => {
    expect(parseCursor(encodeCursor({ ts: 1_765_000_000_000, id: 42 }))).toEqual({ ts: 1_765_000_000_000, id: 42 });
    for (const bad of ['', '1', '1.', '.1', '-1.2', '1.2.3', '1e3.4', ' 1.2', '1.2 ', '9999999999999999.1', 'x.y', '1;DROP.2']) expect(parseCursor(bad), bad).toBeNull();
  });

  it('toPage trims the probe row and only offers a next page when there is one', () => {
    const rows = [5, 4, 3].map((id) => ({ ts: 100, id }));
    expect(toPage(rows, 2, key)).toEqual({ items: rows.slice(0, 2), next: '100.4' });
    expect(toPage(rows.slice(0, 2), 2, key)).toEqual({ items: rows.slice(0, 2), next: null });
    expect(toPage([], 2, key)).toEqual({ items: [], next: null });
  });

  it('mergeNewest keeps rows already loaded when the first page moves on (no gap), fresh rows win', () => {
    const loaded = [10, 9, 8, 7, 6, 5].map((id) => ({ ts: id * 10, id, v: 'old' }));
    const fresh = [12, 11, 10, 9].map((id) => ({ ts: id * 10, id, v: 'new' }));
    const out = mergeNewest(fresh, loaded, key);
    expect(out.map((r) => r.id)).toEqual([12, 11, 10, 9, 8, 7, 6, 5]);
    expect(out.find((r) => r.id === 10)!.v).toBe('new');
  });
});
