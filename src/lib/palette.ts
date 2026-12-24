/** Command palette: item model and a small, dependency-free ranker. Pure, so it is unit-tested. */

export type PaletteKind = 'route' | 'device' | 'monitor' | 'container' | 'file';

export type PaletteItem = {
  /** Unique across kinds, e.g. "monitor:3". Also used for the option element id. */
  id: string;
  kind: PaletteKind;
  title: string;
  /** Secondary text: target, IP, image, folder. Searched with a lower weight. */
  sub?: string;
  href: string;
  /** Status kind for StatusLabel (devices, monitors, containers). */
  status?: 'up' | 'degraded' | 'down' | 'pending' | 'maintenance' | 'paused' | 'unknown';
  /** Extra search words that are not displayed (e.g. "alerts" for the Alerts route). */
  keywords?: string;
  /** File hub folder (shown with a folder icon). */
  folder?: boolean;
};

export const KIND_ORDER: PaletteKind[] = ['route', 'device', 'monitor', 'container', 'file'];
export const KIND_LABEL: Record<PaletteKind, string> = {
  route: 'Pages',
  device: 'Devices',
  monitor: 'Monitors',
  container: 'Containers',
  file: 'Files',
};

/**
 * Scores how well `query` matches `text` (both compared case-insensitively).
 * 0 = no match. Higher is better: exact > prefix > word start > substring > in-order letters.
 */
export function matchScore(text: string, query: string): number {
  const t = text.toLowerCase();
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  if (!t) return 0;
  if (t === q) return 1000;
  if (t.startsWith(q)) return 800 - Math.min(100, t.length - q.length);
  const at = t.indexOf(q);
  if (at > 0) {
    const wordStart = /[\s\-_./:]/.test(t[at - 1]!);
    return (wordStart ? 600 : 400) - Math.min(100, at);
  }
  // Letters in order (e.g. "jfn" → "jellyfin"). Reward consecutive runs, penalise gaps.
  let ti = 0;
  let score = 200;
  let prev = -2;
  for (const ch of q) {
    if (ch === ' ') continue;
    const found = t.indexOf(ch, ti);
    if (found < 0) return 0;
    score += found === prev + 1 ? 6 : -Math.min(12, found - ti);
    prev = found;
    ti = found + 1;
  }
  return Math.max(1, score);
}

/** Best score across title (full weight), keywords and sub text (lower weight). */
export function itemScore(item: PaletteItem, query: string): number {
  const title = matchScore(item.title, query);
  const kw = item.keywords ? matchScore(item.keywords, query) * 0.7 : 0;
  const sub = item.sub ? matchScore(item.sub, query) * 0.5 : 0;
  return Math.max(title, kw, sub);
}

export type PaletteGroup = { kind: PaletteKind; label: string; items: PaletteItem[] };

/**
 * Filters and orders items, grouped by kind in KIND_ORDER. Within a group: score, then title.
 * Empty query keeps the input order (pages first, as given). `perGroup` caps each group.
 */
export function rankPalette(items: PaletteItem[], query: string, perGroup = 6): PaletteGroup[] {
  const q = query.trim();
  const scored = items
    .map((item, i) => ({ item, i, s: q ? itemScore(item, q) : 1 }))
    .filter((x) => x.s > 0);
  const groups: PaletteGroup[] = [];
  for (const kind of KIND_ORDER) {
    const inKind = scored.filter((x) => x.item.kind === kind);
    if (!inKind.length) continue;
    inKind.sort((a, b) => (q ? b.s - a.s || a.item.title.localeCompare(b.item.title) : a.i - b.i));
    groups.push({ kind, label: KIND_LABEL[kind], items: inKind.slice(0, perGroup).map((x) => x.item) });
  }
  // With a query, the group holding the single best hit comes first.
  if (q && groups.length > 1) {
    const best = (g: PaletteGroup) => itemScore(g.items[0]!, q);
    groups.sort((a, b) => best(b) - best(a) || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  }
  return groups;
}

/** Ctrl+K / Cmd+K, without Shift or Alt. */
export function isPaletteShortcut(e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }) {
  return (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k';
}

/** Index of the next option, wrapping around. */
export function stepIndex(current: number, delta: number, count: number): number {
  if (count <= 0) return -1;
  if (current < 0) return delta > 0 ? 0 : count - 1;
  return (((current + delta) % count) + count) % count;
}

/** Deep link for a file hub entry: folders open, files open their folder with a preview. */
export function fileHref(path: string, isDir: boolean): string {
  if (isDir) return `/files?path=${encodeURIComponent(path)}`;
  const slash = path.lastIndexOf('/');
  const dir = slash < 0 ? '' : path.slice(0, slash);
  const name = slash < 0 ? path : path.slice(slash + 1);
  return `/files?${dir ? `path=${encodeURIComponent(dir)}&` : ''}open=${encodeURIComponent(name)}`;
}

/** Static destinations. `keywords` hold words people type for them. */
export const ROUTE_ITEMS: PaletteItem[] = [
  { id: 'route:/', kind: 'route', title: 'Rack', href: '/', keywords: 'home 3d hardware devices' },
  { id: 'route:/topology', kind: 'route', title: 'Network map', href: '/topology', keywords: 'topology network switch latency docker bridges' },
  { id: 'route:/monitors', kind: 'route', title: 'Monitors', href: '/monitors', keywords: 'uptime checks' },
  { id: 'route:/monitors?new=1', kind: 'route', title: 'New monitor', href: '/monitors?new=1', keywords: 'create add check' },
  { id: 'route:/monitors?tab=maintenance', kind: 'route', title: 'Maintenance windows', href: '/monitors?tab=maintenance', keywords: 'schedule downtime' },
  { id: 'route:/monitors?tab=alerts', kind: 'route', title: 'Alert channels', href: '/monitors?tab=alerts', keywords: 'notifications webhook discord slack telegram ntfy' },
  { id: 'route:/files', kind: 'route', title: 'Files', href: '/files', keywords: 'storage upload' },
  { id: 'route:/docker', kind: 'route', title: 'Docker', href: '/docker', keywords: 'containers' },
  { id: 'route:/logs', kind: 'route', title: 'Event log', href: '/logs', keywords: 'logs events' },
  { id: 'route:/logs?tab=incidents', kind: 'route', title: 'Incident log', href: '/logs?tab=incidents', keywords: 'logs outages' },
  { id: 'route:/settings', kind: 'route', title: 'Settings', href: '/settings', keywords: 'preferences hardware rack agents password backup' },
  { id: 'route:/status', kind: 'route', title: 'Public status page', href: '/status', keywords: 'status' },
];
