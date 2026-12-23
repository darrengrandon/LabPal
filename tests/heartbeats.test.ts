import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { openDb, type DB } from '@/server/db';
import { heartbeats, monitors } from '@/server/db/schema';
import { countsSince, listMonitors, statusPageData } from '@/server/queries';
import type { StatusCounts } from '@/server/monitor/uptime';

const DAY = 86_400_000;
let db: DB;
let sqlite: ReturnType<typeof openDb>['sqlite'];

beforeEach(() => {
  ({ db, sqlite } = openDb(':memory:'));
});
afterEach(() => sqlite.close());

function addMonitor(name: string, now: number) {
  return db.insert(monitors).values({ name, type: 'tcp', config: '{}', intervalSec: 60, timeoutMs: 5000, retries: 1, isPublic: true, enabled: true, createdAt: now - 31 * DAY }).returning().get().id;
}

/** Ground truth: count raw heartbeats. */
function brute(since: number, ids: number[]): Map<number, StatusCounts> {
  const map = new Map<number, StatusCounts>();
  for (const r of db.select().from(heartbeats).all()) {
    if (r.ts < since || !ids.includes(r.monitorId)) continue;
    const c = map.get(r.monitorId) ?? {};
    c[r.status] = (c[r.status] ?? 0) + 1;
    map.set(r.monitorId, c);
  }
  return map;
}
const plain = (m: Map<number, StatusCounts>) => Object.fromEntries([...m].sort(([a], [b]) => a - b).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).filter(([, n]) => n).sort())]));

describe('heartbeat counts', () => {
  it('match raw counts exactly through inserts, deletes, updates and cascades, for unaligned windows', () => {
    const now = Date.UTC(2026, 5, 15, 13, 37, 21, 123);
    const ids = ['a', 'b', 'c'].map((n) => addMonitor(n, now));
    let seed = 7;
    const rand = () => ((seed = (seed * 48271) % 0x7fffffff) / 0x7fffffff);
    const statuses = ['up', 'down', 'pending', 'maintenance'] as const;
    for (let i = 0; i < 3000; i++) {
      db.insert(heartbeats).values({ monitorId: ids[Math.floor(rand() * 3)]!, ts: now - Math.floor(rand() * 31 * DAY), status: statuses[Math.floor(rand() * 4)]! }).run();
    }
    const check = (label: string) => {
      const live = db.select({ id: monitors.id }).from(monitors).all().map((r) => r.id);
      for (const since of [now - DAY, now - 7 * DAY, now - 30 * DAY, now - 3_600_000 - 1, now - 59_000, now + 1000]) {
        expect(plain(countsSince(db, since, live)), `${label} since ${now - since}`).toEqual(plain(brute(since, live)));
      }
    };
    check('after inserts');
    db.delete(heartbeats).where(sql`${heartbeats.id} % 7 = 0`).run();
    check('after deletes');
    db.update(heartbeats).set({ status: 'down', ts: sql`${heartbeats.ts} - 1800000` }).where(sql`${heartbeats.id} % 5 = 0`).run();
    check('after updates');
    db.delete(heartbeats).where(sql`${heartbeats.ts} < ${now - 10 * DAY}`).run(); // the retention prune
    check('after prune');
    db.delete(monitors).where(eq(monitors.id, ids[1]!)).run(); // cascade
    check('after monitor delete');
    expect(sqlite.prepare('SELECT count(*) AS n FROM heartbeat_hours WHERE n <= 0').get()).toEqual({ n: 0 });
  });

  it('budget: monitor list and status page at 60 monitors × 30 days of 60 s checks (2.6M rows)', () => {
    const now = Date.UTC(2026, 5, 15, 13, 37, 21);
    for (let i = 0; i < 60; i++) addMonitor(`m${String(i).padStart(2, '0')}`, now);
    sqlite.exec(`
      WITH RECURSIVE t(ts) AS (SELECT ${now - 30 * DAY} UNION ALL SELECT ts + 60000 FROM t WHERE ts + 60000 <= ${now})
      INSERT INTO heartbeats (monitor_id, ts, status, latency_ms, message)
      SELECT m.id, t.ts, CASE WHEN (t.ts / 60000 + m.id) % 97 = 0 THEN 'down' ELSE 'up' END, 12, '' FROM monitors m, t;
    `);
    expect(sqlite.prepare('SELECT count(*) AS n FROM heartbeats').get()).toEqual({ n: 60 * 43_201 });
    const time = (fn: () => unknown) => {
      const runs = [0, 1, 2].map(() => {
        const t = performance.now();
        fn();
        return performance.now() - t;
      });
      return runs.sort((a, b) => a - b)[1]!;
    };
    const list = time(() => listMonitors(db, now));
    const status = time(() => statusPageData(db, now));
    expect(list, 'listMonitors ms').toBeLessThan(250);
    expect(status, 'statusPageData ms').toBeLessThan(250);
    // And the numbers are right: 1 in 97 checks down.
    const m = listMonitors(db, now)[0]!;
    expect(m.uptime.d30).toBeGreaterThan(98.9);
    expect(m.uptime.d30).toBeLessThan(99.1);
  }, 120_000);
});
