import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { openDb, type DB } from '@/server/db';
import { events, heartbeatHours, heartbeats, incidents, monitors } from '@/server/db/schema';
import { setSetting } from '@/server/db/settings';
import { lastPrune, pruneHistory, registerPruner, resetRetentionState, runRetention } from '@/server/retention';
import { isRetentionDays } from '@/lib/retention';
import { exportConfig, importConfig } from '@/server/backup/config';
import { DAY } from '@/server/monitor/uptime';

let dir: string;
let db: DB;
let close: () => void;
const now = Date.UTC(2026, 11, 23, 12);

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'labpal-ret-'));
  const o = openDb(path.join(dir, 't.db'));
  db = o.db;
  close = () => o.sqlite.close();
  resetRetentionState();
});
afterEach(() => {
  close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const addMonitor = (name = 'Web') => db.insert(monitors).values({ name, type: 'http', config: JSON.stringify({ url: 'http://x.lan' }), retries: 1, createdAt: 0 }).returning().get();
const count = (t: typeof heartbeats | typeof events | typeof incidents) => db.select({ n: sql<number>`count(*)` }).from(t).get()!.n;
const rollupTotal = () => db.select({ n: sql<number>`coalesce(sum(${heartbeatHours.n}), 0)` }).from(heartbeatHours).get()!.n;

/** One heartbeat per day for `days` days back from now, per monitor. */
function seed(days: number, ...ids: number[]) {
  for (const id of ids) for (let d = 0; d < days; d++) db.insert(heartbeats).values({ monitorId: id, ts: now - d * DAY - 1000, status: d % 5 ? 'up' : 'down' }).run();
  for (let d = 0; d < days; d++) db.insert(events).values({ ts: now - d * DAY - 1000, level: 'info', source: 'system', message: `day ${d}` }).run();
}

describe('pruneHistory', () => {
  it('keeps exactly the retention period: check results one day longer, events and resolved incidents to the day', () => {
    const a = addMonitor('A');
    const b = addMonitor('B');
    seed(40, a.id, b.id);
    db.insert(incidents).values([
      { monitorId: a.id, startedAt: now - 20 * DAY, resolvedAt: now - 19 * DAY },
      { monitorId: a.id, startedAt: now - 3 * DAY, resolvedAt: now - 2 * DAY },
      { monitorId: b.id, startedAt: now - 30 * DAY, resolvedAt: null }, // ongoing: always kept
    ]).run();
    const r = pruneHistory(db, now, 7);
    // Days 0..7 of check results remain (7 + 1 day of margin), days 0..6 of events.
    expect(r).toMatchObject({ heartbeats: 2 * (40 - 8), events: 40 - 7, incidents: 1, before: now - 7 * DAY });
    expect(count(heartbeats)).toBe(16);
    expect(count(events)).toBe(7);
    expect(db.select().from(incidents).all().map((i) => i.resolvedAt === null || i.resolvedAt > now - 7 * DAY)).toEqual([true, true]);
    // The hourly rollups follow the deletes through their triggers.
    expect(rollupTotal()).toBe(count(heartbeats));
  });

  it('removes nothing that is still inside the period, and is idempotent', () => {
    const a = addMonitor();
    seed(30, a.id);
    expect(pruneHistory(db, now, 30)).toMatchObject({ heartbeats: 0, events: 0, incidents: 0 });
    expect(pruneHistory(db, now, 365)).toMatchObject({ heartbeats: 0, events: 0 });
    pruneHistory(db, now, 7);
    expect(pruneHistory(db, now, 7)).toMatchObject({ heartbeats: 0, events: 0, incidents: 0 });
  });

  it('deletes large backlogs in batches until done', () => {
    const a = addMonitor();
    const old = now - 400 * DAY;
    const rows = Array.from({ length: 12_345 }, (_, i) => ({ monitorId: a.id, ts: old + i, status: 'up' as const }));
    for (let i = 0; i < rows.length; i += 1000) db.insert(heartbeats).values(rows.slice(i, i + 1000)).run();
    const ev = Array.from({ length: 11_000 }, (_, i) => ({ ts: old + i, level: 'info' as const, source: 'system' as const, message: 'x' }));
    for (let i = 0; i < ev.length; i += 1000) db.insert(events).values(ev.slice(i, i + 1000)).run();
    expect(pruneHistory(db, now, 365)).toMatchObject({ heartbeats: 12_345, events: 11_000 });
    expect(count(heartbeats)).toBe(0);
    expect(rollupTotal()).toBe(0);
  });

  it('runs registered pruners with the cut-off and counts what they removed', () => {
    const seen: number[] = [];
    registerPruner('test', (_db, before) => (seen.push(before), 3));
    try {
      expect(pruneHistory(db, now, 90).extra).toBe(3);
      expect(seen).toEqual([now - 90 * DAY]);
    } finally {
      registerPruner('test', () => 0);
    }
  });
});

describe('runRetention', () => {
  it('uses the setting, logs what it removed, and records the run', () => {
    const a = addMonitor();
    seed(100, a.id);
    setSetting(db, 'retentionDays', 90);
    const r = runRetention(db, now)!;
    expect(r.heartbeats).toBe(100 - 91);
    expect(lastPrune()).toMatchObject({ at: now, days: 90, heartbeats: 9, events: 10 });
    const log = db.select().from(events).all().find((e) => e.message.startsWith('Retention:'));
    expect(log?.message).toBe('Retention: removed 9 check results, 10 events, 0 resolved incidents, 0 notification records older than 90 days');
    // Nothing left to remove: no log line.
    runRetention(db, now);
    expect(db.select().from(events).all().filter((e) => e.message.startsWith('Retention:'))).toHaveLength(1);
  });

  it('falls back to 30 days when the stored value is not a choice', () => {
    setSetting(db, 'retentionDays', 45);
    runRetention(db, now);
    expect(lastPrune()?.days).toBe(30);
    expect([7, 30, 90, 365].every(isRetentionDays)).toBe(true);
    expect([0, 45, '30', null].some(isRetentionDays)).toBe(false);
  });
});

describe('retention in the configuration file', () => {
  it('is exported, imported when it is a choice, and ignored otherwise', () => {
    setSetting(db, 'retentionDays', 90);
    const file = exportConfig(db);
    expect(file.settings).toMatchObject({ retentionDays: 90 });
    setSetting(db, 'retentionDays', 30);
    importConfig(db, file, {});
    expect(exportConfig(db).settings).toMatchObject({ retentionDays: 90 });
    importConfig(db, { ...file, settings: { retentionDays: 45 } }, {});
    expect(exportConfig(db).settings).toMatchObject({ retentionDays: 90 });
  });
});
