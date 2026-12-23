import 'server-only';
import { sql } from 'drizzle-orm';
import type { DB } from '../db';
import { events, incidents, monitors } from '../db/schema';
import { prng } from './sim';

const DAY = 86_400_000;
export const STRESS = { monitors: 60, incidents: 1200, events: 5000 };

/**
 * Scale test data on top of the demo (`DEMO_STRESS=true`, tests only): tops the demo up to
 * 60 monitors with 30 days of 5-minute heartbeats, 1,200 incidents and 5,000 events.
 */
export function seedStress(db: DB, now: number) {
  const rand = prng(7);
  const count = (t: typeof monitors | typeof incidents | typeof events) => db.select({ n: sql<number>`count(*)` }).from(t).get()!.n;
  db.transaction((tx) => {
    const have = count(monitors);
    for (let i = have; i < STRESS.monitors; i++) {
      const n = String(i + 1).padStart(2, '0');
      tx.insert(monitors)
        .values({ name: `Service ${n}`, type: 'tcp', config: JSON.stringify({ host: `10.0.1.${i + 1}`, port: 8000 + i }), intervalSec: 300, timeoutMs: 5000, retries: 1, isPublic: i % 2 === 0, enabled: true, sim: `healthy:${2 + (i % 9)}`, status: 'up', lastCheckAt: now, lastLatencyMs: 2 + (i % 9), lastMessage: 'Connected', createdAt: now - 31 * DAY })
        .run();
    }
    // Heartbeats in one statement (the rollup triggers count them as they go).
    tx.run(sql.raw(`
      WITH RECURSIVE t(ts) AS (SELECT ${now - 30 * DAY} UNION ALL SELECT ts + 300000 FROM t WHERE ts + 300000 <= ${now})
      INSERT INTO heartbeats (monitor_id, ts, status, latency_ms, message)
      SELECT m.id, t.ts, CASE WHEN (t.ts / 300000 + m.id) % 211 = 0 THEN 'down' ELSE 'up' END, 2 + m.id % 9, 'Connected'
      FROM monitors m, t WHERE m.name LIKE 'Service %'
    `));
    const ids = tx.select({ id: monitors.id }).from(monitors).all().map((r) => r.id);
    const extraIncidents = STRESS.incidents - count(incidents);
    for (let i = 0; i < extraIncidents; i++) {
      const startedAt = now - 30 * DAY + Math.floor(rand() * 30 * DAY);
      tx.insert(incidents).values({ monitorId: ids[i % ids.length]!, startedAt, resolvedAt: startedAt + Math.floor(60_000 + rand() * 3 * 3600_000), cause: i % 3 ? 'Connection refused' : `Timeout after 5000 ms (attempt ${1 + (i % 3)})` }).run();
    }
    const sources = ['monitor', 'alert', 'docker', 'auth', 'system', 'files', 'agent'] as const;
    const extraEvents = STRESS.events - count(events);
    for (let i = 0; i < extraEvents; i++) {
      const source = sources[i % sources.length]!;
      tx.insert(events).values({ ts: now - Math.floor(rand() * 30 * DAY), level: i % 17 === 0 ? 'error' : i % 5 === 0 ? 'warn' : 'info', source, message: `${source} event ${i + 1}: ${'routine check completed '.repeat(1 + (i % 3)).trim()}` }).run();
    }
  });
}
