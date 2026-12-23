import { afterEach, beforeEach, expect, it } from 'vitest';
import { openDb, type DB } from '@/server/db';
import { events, incidents, monitors } from '@/server/db/schema';
import { listEvents, listIncidents } from '@/server/queries';
import { parseCursor } from '@/lib/cursor';

let db: DB;
let close: () => void;
beforeEach(() => {
  const o = openDb(':memory:');
  db = o.db;
  close = () => o.sqlite.close();
});
afterEach(() => close());

const T0 = Date.UTC(2026, 0, 1);

function walk<T extends { id: number }>(page: (before: ReturnType<typeof parseCursor>) => { items: T[]; next: string | null }, during?: () => void) {
  const seen: T[] = [];
  let before: ReturnType<typeof parseCursor> = null;
  let pages = 0;
  for (;;) {
    const p = page(before);
    pages++;
    seen.push(...p.items);
    if (pages === 2) during?.();
    if (!p.next) break;
    before = parseCursor(p.next);
    expect(before).not.toBeNull();
  }
  return { seen, pages };
}

it('incidents: every row exactly once, newest first, across ties and while new rows arrive', () => {
  const m = db.insert(monitors).values({ name: 'm', type: 'tcp', config: '{}', intervalSec: 60, timeoutMs: 5000, retries: 1, isPublic: false, enabled: true, createdAt: T0 }).returning().get().id;
  // 1,200 incidents, many sharing a start time (ties must be broken by id).
  db.insert(incidents).values(Array.from({ length: 1200 }, (_, i) => ({ monitorId: m, startedAt: T0 + Math.floor(i / 3) * 60_000, cause: `c${i}` }))).run();
  const { seen, pages } = walk(
    (before) => listIncidents(db, { limit: 100, before }),
    () => db.insert(incidents).values({ monitorId: m, startedAt: T0 + 10_000 * 60_000, cause: 'new' }).run(),
  );
  expect(pages).toBe(12);
  expect(seen).toHaveLength(1200);
  expect(new Set(seen.map((r) => r.id)).size).toBe(1200);
  for (let i = 1; i < seen.length; i++) {
    const a = seen[i - 1]!;
    const b = seen[i]!;
    expect(a.startedAt > b.startedAt || (a.startedAt === b.startedAt && a.id > b.id)).toBe(true);
  }
});

it('events: filters hold across pages; the last page reports no next cursor', () => {
  const sources = ['monitor', 'docker', 'auth', 'files', 'system'] as const;
  db.insert(events).values(Array.from({ length: 5000 }, (_, i) => ({ ts: T0 + Math.floor(i / 2) * 1000, level: i % 10 === 0 ? ('error' as const) : ('info' as const), source: sources[i % 5]!, message: `e${i}` }))).run();
  const all = walk((before) => listEvents(db, { limit: 100, before }));
  expect(all.pages).toBe(50);
  expect(new Set(all.seen.map((r) => r.id)).size).toBe(5000);
  const errors = walk((before) => listEvents(db, { level: 'error', limit: 100, before }));
  expect(errors.seen).toHaveLength(500);
  expect(errors.seen.every((e) => e.level === 'error')).toBe(true);
  const docker = walk((before) => listEvents(db, { source: 'docker', limit: 333, before }));
  expect(docker.seen).toHaveLength(1000);
  expect(docker.pages).toBe(4);
  expect(listEvents(db, { source: 'agent' })).toEqual({ items: [], next: null });
});

it('the stress seed reaches its targets on top of the demo', async () => {
  const { seedDemo } = await import('@/server/demo/seed');
  const { STRESS } = await import('@/server/demo/stress');
  const prev = { demo: process.env.DEMO_MODE, stress: process.env.DEMO_STRESS };
  process.env.DEMO_MODE = 'true';
  process.env.DEMO_STRESS = 'true';
  try {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'labpal-stress-'));
    await seedDemo(db, path.join(dir, 'files'));
    fs.rmSync(dir, { recursive: true, force: true });
  } finally {
    process.env.DEMO_MODE = prev.demo;
    process.env.DEMO_STRESS = prev.stress;
    if (prev.demo === undefined) delete process.env.DEMO_MODE;
    if (prev.stress === undefined) delete process.env.DEMO_STRESS;
  }
  const n = (t: typeof monitors | typeof incidents | typeof events) => db.select().from(t).all().length;
  expect(n(monitors)).toBe(STRESS.monitors);
  expect(n(incidents)).toBe(STRESS.incidents);
  expect(n(events)).toBe(STRESS.events);
}, 60_000);
