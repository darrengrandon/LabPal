import { describe, expect, it } from 'vitest';
import { fileHref, isPaletteShortcut, matchScore, rankPalette, ROUTE_ITEMS, stepIndex, type PaletteItem } from '@/lib/palette';

const items: PaletteItem[] = [
  ...ROUTE_ITEMS,
  { id: 'device:atlas', kind: 'device', title: 'atlas', sub: '10.0.0.10 · Dell PowerEdge R740', href: '/?device=atlas' },
  { id: 'device:vault', kind: 'device', title: 'vault', sub: '10.0.0.30 · Synology DS923+', href: '/?device=vault' },
  { id: 'monitor:1', kind: 'monitor', title: 'Jellyfin', sub: 'https://jellyfin.lab.home/health', href: '/monitors/1' },
  { id: 'monitor:2', kind: 'monitor', title: 'NAS SMB', sub: '10.0.0.30:445', href: '/monitors/2' },
  { id: 'container:abc', kind: 'container', title: 'jellyfin', sub: 'jellyfin/jellyfin:10.10', href: '/docker?logs=abc' },
];

describe('matchScore', () => {
  it('orders exact > prefix > word start > substring > subsequence > none', () => {
    const exact = matchScore('vault', 'vault');
    const prefix = matchScore('vaultwarden', 'vault');
    const word = matchScore('my vault', 'vault');
    const sub = matchScore('myvault', 'vault');
    const seq = matchScore('v-a-u-l-t', 'vault');
    expect(exact).toBeGreaterThan(prefix);
    expect(prefix).toBeGreaterThan(word);
    expect(word).toBeGreaterThan(sub);
    expect(sub).toBeGreaterThan(seq);
    expect(seq).toBeGreaterThan(0);
    expect(matchScore('atlas', 'xyz')).toBe(0);
    expect(matchScore('atlas', 'sa')).toBe(0); // letters out of order
  });

  it('is case-insensitive and ignores surrounding spaces', () => {
    expect(matchScore('Jellyfin', '  JELLY ')).toBeGreaterThan(700);
  });

  it('empty query matches everything with a neutral score', () => {
    expect(matchScore('anything', '')).toBe(1);
  });
});

describe('rankPalette', () => {
  it('empty query lists pages first in their given order', () => {
    const g = rankPalette(items, '');
    expect(g[0]!.kind).toBe('route');
    expect(g[0]!.items[0]!.title).toBe('Rack');
    expect(g.map((x) => x.kind)).toEqual(['route', 'device', 'monitor', 'container']);
  });

  it('puts the group with the best hit first', () => {
    const g = rankPalette(items, 'jelly');
    expect(g[0]!.kind).toBe('monitor');
    expect(g.find((x) => x.kind === 'container')!.items[0]!.title).toBe('jellyfin');
    expect(g.some((x) => x.kind === 'route')).toBe(false);
  });

  it('matches secondary text (IP, target) with lower weight', () => {
    const g = rankPalette(items, '10.0.0.30');
    const titles = g.flatMap((x) => x.items.map((i) => i.title));
    expect(titles).toContain('vault');
    expect(titles).toContain('NAS SMB');
    expect(titles).not.toContain('atlas');
  });

  it('matches route keywords', () => {
    const g = rankPalette(items, 'discord');
    expect(g[0]!.items[0]!.title).toBe('Alert channels');
  });

  it('caps each group', () => {
    const many = Array.from({ length: 20 }, (_, i): PaletteItem => ({ id: `monitor:${i}`, kind: 'monitor', title: `svc-${i}`, href: `/monitors/${i}` }));
    expect(rankPalette(many, 'svc', 6)[0]!.items).toHaveLength(6);
  });

  it('returns nothing for a query that matches nothing', () => {
    expect(rankPalette(items, 'qqqqzzz')).toEqual([]);
  });
});

describe('stepIndex', () => {
  it('wraps both ways and handles empty lists', () => {
    expect(stepIndex(-1, 1, 3)).toBe(0);
    expect(stepIndex(-1, -1, 3)).toBe(2);
    expect(stepIndex(2, 1, 3)).toBe(0);
    expect(stepIndex(0, -1, 3)).toBe(2);
    expect(stepIndex(0, 1, 0)).toBe(-1);
  });
});

describe('fileHref', () => {
  it('links folders directly and files through their folder', () => {
    expect(fileHref('media/photos', true)).toBe('/files?path=media%2Fphotos');
    expect(fileHref('media/photos/a b.png', false)).toBe('/files?path=media%2Fphotos&open=a%20b.png');
    expect(fileHref('readme.md', false)).toBe('/files?open=readme.md');
  });
});

describe('isPaletteShortcut', () => {
  const k = (o: Partial<{ key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }>) => ({ key: 'k', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...o });
  it('accepts Ctrl+K and Cmd+K in either case, nothing else', () => {
    expect(isPaletteShortcut(k({ ctrlKey: true }))).toBe(true);
    expect(isPaletteShortcut(k({ metaKey: true, key: 'K' }))).toBe(true);
    expect(isPaletteShortcut(k({}))).toBe(false);
    expect(isPaletteShortcut(k({ ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(isPaletteShortcut(k({ ctrlKey: true, altKey: true }))).toBe(false);
    expect(isPaletteShortcut(k({ ctrlKey: true, key: 'j' }))).toBe(false);
  });
});
