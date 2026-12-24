import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { openDb, type DB } from '@/server/db';
import { channels, heartbeats, hosts, incidents, maintenance, monitorChannels, monitors } from '@/server/db/schema';
import { getSetting, setSetting, ensureSecret } from '@/server/db/settings';
import { runMonitor } from '@/server/monitor/runner';
import { listMonitors, statusPageData, listHosts } from '@/server/queries';
import { upsertTelemetry } from '@/server/hosts/ingest';
import { seedDemo } from '@/server/demo/seed';

let dir: string;
let db: DB;
let close: () => void;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'labpal-db-'));
  const o = openDb(path.join(dir, 't.db'));
  db = o.db;
  close = () => o.sqlite.close();
});
afterEach(() => {
  close();
  fs.rmSync(dir, { recursive: true, force: true });
});

function addMonitor(extra: Partial<typeof monitors.$inferInsert> = {}) {
  return db
    .insert(monitors)
    .values({ name: 'Web', type: 'http', config: JSON.stringify({ url: 'http://x.lan' }), retries: 1, createdAt: 0, ...extra })
    .returning()
    .get();
}

describe('drizzle schema + migrations', () => {
  it('enables WAL mode, busy_timeout = 5000, and foreign keys on startup', () => {
    const o = openDb(path.join(dir, 'pragmas.db'));
    try {
      expect(o.sqlite.pragma('journal_mode', { simple: true })).toBe('wal');
      expect(o.sqlite.pragma('busy_timeout', { simple: true })).toBe(5000);
      expect(o.sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
    } finally {
      o.sqlite.close();
    }
  });

  it('creates all tables and enforces foreign keys with cascade', () => {
    const m = addMonitor();
    db.insert(heartbeats).values({ monitorId: m.id, ts: 1, status: 'up' }).run();
    db.insert(incidents).values({ monitorId: m.id, startedAt: 1 }).run();
    db.delete(monitors).where(eq(monitors.id, m.id)).run();
    expect(db.select().from(heartbeats).all()).toHaveLength(0);
    expect(db.select().from(incidents).all()).toHaveLength(0);
    expect(() => db.insert(heartbeats).values({ monitorId: 999, ts: 1, status: 'up' }).run()).toThrow();
  });

  it('settings round-trip with defaults', () => {
    expect(getSetting(db, 'dockerActions')).toBe(false);
    setSetting(db, 'dockerActions', true);
    expect(getSetting(db, 'dockerActions')).toBe(true);
    const s = ensureSecret(db, 'ingestToken');
    expect(s.length).toBeGreaterThan(20);
    expect(ensureSecret(db, 'ingestToken')).toBe(s);
  });
});

describe('monitor runner (integration)', () => {
  it('opens an incident and alerts after retries, resolves on recovery', async () => {
    const m = addMonitor();
    const ch = db.insert(channels).values({ name: 'hook', type: 'webhook', config: JSON.stringify({ url: 'https://example.com/h' }), createdAt: 0 }).returning().get();
    db.insert(monitorChannels).values({ monitorId: m.id, channelId: ch.id }).run();
    const fetchImpl = vi.fn(async () => new Response(null, { status: 200 }));
    let t = 1000;
    const run = (ok: boolean) =>
      runMonitor(db, db.select().from(monitors).where(eq(monitors.id, m.id)).get()!, {
        check: async () => ({ ok, latencyMs: ok ? 12 : null, message: ok ? 'HTTP 200' : 'HTTP 503' }),
        fetchImpl: fetchImpl as unknown as typeof fetch,
        now: () => (t += 60_000),
      });

    await run(true);
    await run(false); // pending (retry 1)
    expect(db.select().from(monitors).get()!.status).toBe('pending');
    expect(fetchImpl).not.toHaveBeenCalled();
    await run(false); // down
    expect(db.select().from(monitors).get()!.status).toBe('down');
    expect(db.select().from(incidents).all()).toMatchObject([{ resolvedAt: null, cause: 'HTTP 503' }]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await run(true);
    expect(db.select().from(incidents).get()!.resolvedAt).not.toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String((fetchImpl.mock.calls[1] as unknown as [string, RequestInit])[1].body)).event).toBe('up');

    const [view] = listMonitors(db, t);
    expect(view!.beats.map((b) => b.status)).toEqual(['up', 'pending', 'down', 'up']);
    expect(view!.uptime.d1).toBeCloseTo((2 / 3) * 100);
  });

  it('maintenance windows suppress downtime', async () => {
    const m = addMonitor({ retries: 0 });
    db.insert(maintenance).values({ title: 'w', startsAt: 0, endsAt: 10_000, monitorIds: '[]', createdAt: 0 }).run();
    await runMonitor(db, m, { check: async () => ({ ok: false, latencyMs: null, message: 'x' }), now: () => 5000 });
    expect(db.select().from(monitors).get()!.status).toBe('maintenance');
    expect(db.select().from(incidents).all()).toHaveLength(0);
  });

  it('skips paused monitors', async () => {
    const m = addMonitor({ enabled: false });
    expect(await runMonitor(db, m, { check: async () => ({ ok: true, latencyMs: 1, message: '' }) })).toBeNull();
    expect(db.select().from(heartbeats).all()).toHaveLength(0);
  });

  it('status page exposes only public monitors', () => {
    addMonitor({ name: 'Private' });
    addMonitor({ name: 'Public', isPublic: true });
    expect(statusPageData(db).monitors.map((m) => m.name)).toEqual(['Public']);
  });

  it('status page daily bars count every check of the day', () => {
    const { id } = addMonitor({ name: 'Daily', isPublic: true });
    const now = Date.UTC(2026, 11, 20, 23, 0);
    const dayStart = Date.UTC(2026, 11, 20);
    const rows = Array.from({ length: 200 }, (_, i) => ({ monitorId: id, ts: dayStart + i * 60_000, status: i < 2 ? 'down' : 'up', latencyMs: 5 }));
    db.insert(heartbeats).values(rows as (typeof heartbeats.$inferInsert)[]).run();
    const day = statusPageData(db, now).monitors[0]!.days.at(-1)!;
    expect(day.uptime).toBeCloseTo(99, 5);
    expect(day.status).toBe('degraded');
  });
});

describe('hosts', () => {
  const tel = { cpu: 12, memUsed: 1, memTotal: 4, temp: 50, rx: 1, tx: 1, linkUp: true, uptimeSec: 10, load: 0.1, disks: [] };
  it('ingest upsert keeps user-edited fields', () => {
    upsertTelemetry(db, { hostId: 'pi', name: 'pi', archetype: 'sbc', model: 'Pi', os: '', arch: 'arm64', ip: '', telemetry: tel }, 'agent', 1000);
    db.update(hosts).set({ name: 'Renamed', archetype: 'minipc' }).run();
    upsertTelemetry(db, { hostId: 'pi', name: 'pi', archetype: 'sbc', model: 'Pi 5', os: '', arch: 'arm64', ip: '', telemetry: { ...tel, cpu: 95 } }, 'agent', 2000);
    const [h] = listHosts(db, 2500);
    expect(h).toMatchObject({ name: 'Renamed', archetype: 'minipc', model: 'Pi 5', status: 'degraded' });
    expect(listHosts(db, 2000 + 120_000)[0]!.status).toBe('down');
  });
});

describe('demo seed', () => {
  it('seeds a mixed homelab with history, incidents and files', async () => {
    const files = path.join(dir, 'files');
    fs.mkdirSync(files);
    const now = Date.now();
    await seedDemo(db, files, now);
    await seedDemo(db, files, now); // idempotent
    const hs = listHosts(db, now);
    expect(hs.map((h) => h.archetype).sort()).toEqual(['minipc', 'nas', 'rack1u', 'rack2u', 'sbc', 'switch', 'tower']);
    const ms = listMonitors(db, now);
    expect(ms).toHaveLength(8);
    expect(ms.find((m) => m.name === 'MinIO S3')!.status).toBe('down');
    expect(ms.find((m) => m.name === 'Jellyfin')!.uptime.d30).toBe(100);
    expect(db.select().from(incidents).all().length).toBeGreaterThan(1);
    expect(fs.existsSync(path.join(files, 'Manuals/ups-runbook.pdf'))).toBe(true);
    expect(fs.readFileSync(path.join(files, 'Media/rack-front.png')).subarray(1, 4).toString()).toBe('PNG');
  });
});
