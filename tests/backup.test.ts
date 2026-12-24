import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { count, eq } from 'drizzle-orm';
import { migrationsFolder, openDb, type DB } from '@/server/db';
import { channels, heartbeats, hosts, incidents, monitorChannels, monitors, racks } from '@/server/db/schema';
import { getSetting, setSetting } from '@/server/db/settings';
import { seedDemo } from '@/server/demo/seed';
import { exportConfig, importConfig } from '@/server/backup/config';
import { isKumaBackup, kumaToConfig } from '@/server/backup/kuma';
import { restoreInPlace, snapshot, validateBackup, saveBody, pruneSafetyCopies } from '@/server/backup/sqlite';
import { exportFileName, exportTable, toCsv } from '@/server/backup/tabular';
import type Database from 'better-sqlite3';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';

let dir: string;
const open: { db: DB; sqlite: Database.Database }[] = [];
function fresh(name: string) {
  const o = openDb(path.join(dir, name));
  open.push(o);
  return o;
}
const n = (db: DB, t: SQLiteTable) => db.select({ n: count() }).from(t).get()!.n;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'labpal-backup-'));
});
afterEach(() => {
  for (const o of open.splice(0)) if (o.sqlite.open) o.sqlite.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('toCsv', () => {
  const cols = [
    { key: 'name', get: (r: { name: string; v: number | null }) => r.name },
    { key: 'v', get: (r: { name: string; v: number | null }) => r.v },
  ];
  it('quotes commas, quotes and newlines; keeps numbers, blanks nulls', () => {
    const csv = toCsv(cols, [
      { name: 'a,b', v: 1.5 },
      { name: 'say "hi"', v: null },
      { name: 'two\nlines', v: -3 },
    ]);
    expect(csv).toBe('name,v\r\n"a,b",1.5\r\n"say ""hi""",\r\n"two\nlines",-3\r\n');
  });
  it('neutralises spreadsheet formulas in text cells only', () => {
    const csv = toCsv(cols, [
      { name: '=HYPERLINK("http://evil")', v: -1 },
      { name: '+1', v: 0 },
      { name: '-cmd', v: 0 },
      { name: '@SUM(A1)', v: 0 },
      { name: '\tx', v: 0 },
    ]);
    const lines = csv.trim().split('\r\n').slice(1);
    expect(lines).toEqual([`"'=HYPERLINK(""http://evil"")",-1`, "'+1,0", "'-cmd,0", "'@SUM(A1),0", "'\tx,0"]);
  });
  it('names files with a UTC stamp', () => {
    expect(exportFileName('incidents', 'csv', Date.UTC(2026, 11, 23, 18, 40))).toBe('labpal-incidents-20261223-1840.csv');
  });
});

describe('config export / import', () => {
  it('round-trips a seeded install into an empty one, including channel links and maintenance', async () => {
    const a = fresh('a.db');
    await seedDemo(a.db, path.join(dir, 'files'));
    setSetting(a.db, 'statusTitle', 'Lab status');
    const file = JSON.parse(JSON.stringify(exportConfig(a.db)));
    expect(file.format).toBe('labpal-config');
    expect(file.monitors.length).toBe(n(a.db, monitors));

    const b = fresh('b.db');
    const s = importConfig(b.db, file);
    expect(s.created.monitors).toBe(file.monitors.length);
    expect(s.created.channels).toBe(file.channels.length);
    expect(s.created.racks).toBe(file.racks.length);
    expect(s.created.maintenance).toBe(file.maintenance.length);
    expect(getSetting(b.db, 'statusTitle')).toBe('Lab status');
    // Hosts are not on the new install yet: placement is skipped, not invented.
    expect(s.skipped.filter((x) => x.kind === 'host').length).toBe(file.hosts.length);
    // Every demo monitor is linked to the demo channel.
    expect(b.db.select({ n: count() }).from(monitorChannels).get()!.n).toBe(file.monitors.length);
    // No history is copied.
    expect(n(b.db, heartbeats)).toBe(0);
    expect(n(b.db, incidents)).toBe(0);
  });

  it('is idempotent: a second import creates nothing and links to existing channels', async () => {
    const a = fresh('a.db');
    await seedDemo(a.db, path.join(dir, 'files'));
    const file = exportConfig(a.db);
    const b = fresh('b.db');
    importConfig(b.db, file);
    const again = importConfig(b.db, file);
    expect(again.created).toEqual({ monitors: 0, channels: 0, racks: 0, maintenance: 0 });
    expect(again.skipped.some((x) => x.kind === 'monitor' && /exists/.test(x.reason))).toBe(true);
    expect(n(b.db, monitors)).toBe(file.monitors.length);
  });

  it('dry run reports the same summary and writes nothing', async () => {
    const a = fresh('a.db');
    await seedDemo(a.db, path.join(dir, 'files'));
    const file = exportConfig(a.db);
    const b = fresh('b.db');
    const dry = importConfig(b.db, file, { dryRun: true });
    expect(dry.dryRun).toBe(true);
    expect(dry.created.monitors).toBe(file.monitors.length);
    expect(n(b.db, monitors)).toBe(0);
    expect(n(b.db, channels)).toBe(0);
    expect(getSetting(b.db, 'statusTitle')).toBe('Service status');
    const real = importConfig(b.db, file);
    expect({ ...real, dryRun: true }).toEqual(dry);
  });

  it('skips invalid entries with a reason and imports the rest', () => {
    const b = fresh('b.db');
    const s = importConfig(b.db, {
      format: 'labpal-config',
      version: 1,
      monitors: [
        { name: 'ok', type: 'tcp', config: { host: '10.0.0.5', port: 22 } },
        { name: 'bad port', type: 'tcp', config: { host: '10.0.0.5', port: 70000 } },
        { name: 'flag', type: 'ping', config: { host: '-oProxyCommand=x' } },
        { name: 'weird', type: 'smtp', config: {} },
      ],
      channels: [{ ref: 'x', name: 'bad hook', type: 'discord', config: { webhookUrl: 'javascript:alert(1)' } }],
    });
    expect(s.created.monitors).toBe(1);
    expect(s.skipped.map((x) => x.name).sort()).toEqual(['bad hook', 'bad port', 'flag', 'weird']);
    expect(s.skipped.every((x) => x.reason.length > 0)).toBe(true);
  });

  it('refuses a file that is not a LabPal config', () => {
    const b = fresh('b.db');
    expect(() => importConfig(b.db, { hello: 'world' })).toThrow();
    expect(() => importConfig(b.db, { format: 'labpal-config', version: 99 })).toThrow();
  });

  it('applies rack placement and hardware overrides to hosts that exist', () => {
    const b = fresh('b.db');
    b.db.insert(hosts).values({ id: 'srv', name: 'srv', archetype: 'rack2u', source: 'agent', createdAt: 1 }).run();
    const s = importConfig(b.db, { format: 'labpal-config', version: 1, racks: [{ id: 'r1', name: 'Rack', width: '10', units: 9 }], hosts: [{ id: 'srv', rackId: 'r1', rackU: 3, bayLayout: '25', switchModel: 'mikrotik-crs328' }] });
    expect(s.updated.hosts).toBe(1);
    const h = b.db.select().from(hosts).where(eq(hosts.id, 'srv')).get()!;
    expect([h.rackId, h.rackU, h.bayLayout, h.switchModel]).toEqual(['r1', 3, '25', 'mikrotik-crs328']);
    const exported = exportConfig(b.db);
    expect(exported.hosts.find((x) => x.id === 'srv')).toMatchObject({ bayLayout: '25', switchModel: 'mikrotik-crs328' });
    // Invalid switch model is cleared rather than persisted.
    importConfig(b.db, { format: 'labpal-config', version: 1, hosts: [{ id: 'srv', switchModel: 'no-such-switch' }] });
    expect(b.db.select().from(hosts).where(eq(hosts.id, 'srv')).get()!.switchModel).toBeNull();
  });

  it('telemetry upsert never overwrites user bayLayout or switchModel overrides', async () => {
    const { upsertTelemetry } = await import('@/server/hosts/ingest');
    const b = fresh('b.db');
    b.db.insert(hosts).values({ id: 'sw1', name: 'sw1', archetype: 'switch', source: 'agent', bayLayout: '25', switchModel: 'mikrotik-crs328', createdAt: 1 }).run();
    upsertTelemetry(
      b.db,
      { hostId: 'sw1', name: 'sw1', archetype: 'switch', model: 'Unknown', os: 'Linux', arch: 'arm64', ip: '10.0.0.2', telemetry: { cpu: 5, memUsed: 1, memTotal: 2, temp: null, rx: 0, tx: 0, linkUp: true, uptimeSec: 10, load: null, disks: [] } },
      'agent',
      2000,
    );
    const h = b.db.select().from(hosts).where(eq(hosts.id, 'sw1')).get()!;
    expect([h.bayLayout, h.switchModel]).toEqual(['25', 'mikrotik-crs328']);
  });
});

describe('Uptime Kuma import', () => {
  const kuma = {
    version: '1.23.16',
    notificationList: [
      { id: 1, name: 'Discord ops', active: 1, config: JSON.stringify({ type: 'discord', discordWebhookUrl: 'https://discord.com/api/webhooks/1/abc' }) },
      { id: 2, name: 'Phone', active: true, config: JSON.stringify({ type: 'ntfy', ntfyserverurl: 'https://ntfy.example.com', ntfytopic: 'lab' }) },
      { id: 3, name: 'Mail', active: 1, config: JSON.stringify({ type: 'smtp' }) },
      { id: 4, name: 'Broken', active: 1, config: '{not json' },
    ],
    monitorList: [
      { id: 1, name: 'Jellyfin', type: 'http', url: 'https://jf.lab/health', method: 'GET', interval: 30, maxretries: 3, timeout: 24, accepted_statuscodes: ['200-299', '301'], ignoreTls: 1, active: 1, notificationIDList: { '1': true, '3': true } },
      { id: 2, name: 'HA keyword', type: 'keyword', url: 'http://10.0.0.22:8123', keyword: 'Home', interval: 60, active: 0, notificationIDList: { '2': true } },
      { id: 3, name: 'SSH', type: 'port', hostname: '10.0.0.5', port: 22, interval: 5 },
      { id: 4, name: 'Gateway', type: 'ping', hostname: '10.0.0.1', interval: 120000 },
      { id: 5, name: 'Pi-hole', type: 'dns', hostname: 'pihole.lab', dns_resolve_type: 'A', dns_resolve_server: '10.0.0.21' },
      { id: 6, name: 'Vault', type: 'docker', docker_container: 'vaultwarden' },
      { id: 7, name: 'Inverted', type: 'keyword', url: 'http://x.lab', keyword: 'error', invertKeyword: true },
      { id: 8, name: 'Post', type: 'http', url: 'http://x.lab', method: 'POST' },
      { id: 9, name: 'SRV', type: 'dns', hostname: 'x.lab', dns_resolve_type: 'SRV' },
      { id: 10, name: 'Push', type: 'push' },
      { id: 11, name: 'Group', type: 'group' },
    ],
  };

  it('detects the format', () => {
    expect(isKumaBackup(kuma)).toBe(true);
    expect(isKumaBackup({ format: 'labpal-config' })).toBe(false);
    expect(isKumaBackup(null)).toBe(false);
  });

  it('maps monitors and notifications; skips what cannot be checked the same way', () => {
    const { config, skipped } = kumaToConfig(kuma);
    const byName = Object.fromEntries((config.monitors ?? []).map((m) => [m.name, m]));
    expect(Object.keys(byName).sort()).toEqual(['Gateway', 'HA keyword', 'Jellyfin', 'Pi-hole', 'SSH', 'Vault']);
    expect(byName.Jellyfin).toMatchObject({ type: 'http', intervalSec: 30, retries: 3, timeoutMs: 24000, enabled: true, channels: ['kuma-1'], config: { expectedStatus: '200-299,301', ignoreTls: true, keyword: '' } });
    expect(byName['HA keyword']).toMatchObject({ type: 'http', enabled: false, channels: ['kuma-2'], config: { keyword: 'Home' } });
    expect(byName.SSH).toMatchObject({ type: 'tcp', intervalSec: 10, config: { host: '10.0.0.5', port: 22 } });
    expect(byName.Gateway!.intervalSec).toBe(86400);
    expect(byName['Pi-hole']).toMatchObject({ type: 'dns', config: { recordType: 'A', server: '10.0.0.21' } });
    expect(byName.Vault).toMatchObject({ type: 'docker', config: { container: 'vaultwarden' } });
    expect((config.channels ?? []).map((c) => [c.name, c.type])).toEqual([
      ['Discord ops', 'discord'],
      ['Phone', 'ntfy'],
    ]);
    const reasons = Object.fromEntries(skipped.map((s) => [s.name, s.reason]));
    expect(Object.keys(reasons).sort()).toEqual(['Broken', 'Group', 'Inverted', 'Mail', 'Post', 'Push', 'SRV']);
    expect(reasons.Post).toMatch(/POST/);
    expect(reasons.Mail).toMatch(/smtp/);
  });

  it('imports end to end through importConfig', () => {
    const b = fresh('b.db');
    const { config, skipped } = kumaToConfig(kuma);
    const s = importConfig(b.db, config, { source: 'uptime-kuma', skipped });
    expect(s.source).toBe('uptime-kuma');
    expect(s.created.monitors).toBe(6);
    expect(s.created.channels).toBe(2);
    expect(s.skipped.length).toBe(7);
    const jf = b.db.select().from(monitors).where(eq(monitors.name, 'Jellyfin')).get()!;
    expect(b.db.select().from(monitorChannels).where(eq(monitorChannels.monitorId, jf.id)).all()).toHaveLength(1);
  });

  it('rejects a file without monitorList', () => {
    expect(() => kumaToConfig({ notificationList: [] })).toThrow();
  });
});

describe('SQLite snapshot and restore', () => {
  it('snapshot is a valid LabPal database', async () => {
    const a = fresh('a.db');
    await seedDemo(a.db, path.join(dir, 'files'));
    const snap = path.join(dir, 'snap.db');
    await snapshot(a.sqlite, snap);
    // Every migration this build ships has been applied to the snapshot.
    const shipped = (JSON.parse(fs.readFileSync(path.join(migrationsFolder(), 'meta', '_journal.json'), 'utf8')) as { entries: unknown[] }).entries.length;
    expect(shipped).toBeGreaterThanOrEqual(2);
    expect(validateBackup(snap, migrationsFolder()).migrations).toBe(shipped);
  });

  it('rejects non-SQLite, foreign SQLite, and newer-schema files', async () => {
    const txt = path.join(dir, 'x.db');
    fs.writeFileSync(txt, 'hello, this is not a database at all');
    expect(() => validateBackup(txt, migrationsFolder())).toThrow(/Not a SQLite/);

    const { default: Sqlite } = await import('better-sqlite3');
    const foreign = path.join(dir, 'foreign.db');
    const f = new Sqlite(foreign);
    f.exec('CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT)');
    f.close();
    expect(() => validateBackup(foreign, migrationsFolder())).toThrow(/Not a LabPal database/);

    const a = fresh('a.db');
    a.sqlite.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES ('future', 1)").run();
    const snap = path.join(dir, 'future.db');
    await snapshot(a.sqlite, snap);
    expect(() => validateBackup(snap, migrationsFolder())).toThrow(/newer LabPal/);
  });

  it('restores in place: data comes back, the handle keeps working, a safety copy is kept', async () => {
    const live = fresh('live.db');
    await seedDemo(live.db, path.join(dir, 'files'));
    const before = { monitors: n(live.db, monitors), beats: n(live.db, heartbeats), incidents: n(live.db, incidents) };
    const titleBefore = getSetting(live.db, 'statusTitle');
    const snap = path.join(dir, 'snap.db');
    await snapshot(live.sqlite, snap);

    // Change the live database after the snapshot.
    live.db.delete(monitors).run();
    setSetting(live.db, 'statusTitle', 'changed');
    live.db.insert(racks).values({ id: 'new', name: 'New', width: '10', units: 6 }).run();
    expect(n(live.db, monitors)).toBe(0);

    const safety = await restoreInPlace(live.sqlite, snap, { dataDir: dir, migrationsDir: migrationsFolder() });
    expect({ monitors: n(live.db, monitors), beats: n(live.db, heartbeats), incidents: n(live.db, incidents) }).toEqual(before);
    // The hourly rollup is rebuilt from the restored heartbeats, not copied: it matches them.
    expect(live.sqlite.prepare('SELECT coalesce(sum(n), 0) AS n FROM heartbeat_hours').get()).toEqual({ n: before.beats });
    expect(getSetting(live.db, 'statusTitle')).toBe(titleBefore);
    expect(live.db.select().from(racks).where(eq(racks.id, 'new')).get()).toBeUndefined();
    expect(live.sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
    // Same connection still writes.
    live.db.insert(racks).values({ id: 'after', name: 'After', width: '19', units: 12 }).run();
    // The safety copy holds the pre-restore state (no monitors, title "changed").
    const s = openDb(safety);
    open.push(s);
    expect(n(s.db, monitors)).toBe(0);
    expect(getSetting(s.db, 'statusTitle')).toBe('changed');
  });

  it('a damaged upload leaves the live database untouched', async () => {
    const live = fresh('live.db');
    await seedDemo(live.db, path.join(dir, 'files'));
    const before = n(live.db, monitors);
    const bad = path.join(dir, 'bad.db');
    fs.writeFileSync(bad, Buffer.concat([Buffer.from('SQLite format 3\0', 'latin1'), Buffer.alloc(4096, 7)]));
    await expect(restoreInPlace(live.sqlite, bad, { dataDir: dir, migrationsDir: migrationsFolder() })).rejects.toThrow();
    expect(n(live.db, monitors)).toBe(before);
  });

  it('keeps only the newest safety copies', () => {
    const d = path.join(dir, 'backups');
    fs.mkdirSync(d);
    for (const s of ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04', '2026-01-05']) fs.writeFileSync(path.join(d, `pre-restore-${s}.db`), '');
    fs.writeFileSync(path.join(d, 'other.db'), '');
    pruneSafetyCopies(d, 3);
    expect(fs.readdirSync(d).sort()).toEqual(['other.db', 'pre-restore-2026-01-03.db', 'pre-restore-2026-01-04.db', 'pre-restore-2026-01-05.db']);
  });

  it('saveBody enforces the size cap and refuses empty bodies', async () => {
    const stream = (chunks: number[]) =>
      new ReadableStream<Uint8Array>({
        start(c) {
          for (const k of chunks) c.enqueue(new Uint8Array(k));
          c.close();
        },
      });
    const dest = path.join(dir, 'up.bin');
    expect(await saveBody(stream([10, 20]), dest, 100)).toBe(30);
    await expect(saveBody(stream([60, 60]), dest, 100)).rejects.toThrow(/larger/);
    expect(fs.existsSync(dest)).toBe(false);
    await expect(saveBody(stream([]), dest, 100)).rejects.toThrow(/empty/);
    await expect(saveBody(null, dest, 100)).rejects.toThrow(/Expected a file/);
  });

  it('saveBody leaves no file behind once it rejects, even when the cap trips on the first chunk', async () => {
    const dest = path.join(dir, 'big.bin');
    const big = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new Uint8Array(500));
        c.close();
      },
    });
    await expect(saveBody(big, dest, 100)).rejects.toThrow(/larger/);
    // The write stream opens its file asynchronously: wait past that before looking.
    await new Promise((r) => setTimeout(r, 100));
    expect(fs.existsSync(dest)).toBe(false);
  });
});

describe('tabular exports', () => {
  it('exports monitors, incidents and events with stable columns', async () => {
    const a = fresh('a.db');
    await seedDemo(a.db, path.join(dir, 'files'));
    const m = exportTable(a.db, 'monitors');
    expect(m.columns.map((c) => c.key)).toContain('uptime_30d_pct');
    expect(m.rows.length).toBe(n(a.db, monitors));
    const i = exportTable(a.db, 'incidents');
    expect(i.rows.length).toBe(n(a.db, incidents));
    expect(i.rows[0]).toHaveProperty('started');
    const e = exportTable(a.db, 'events');
    expect(e.rows.length).toBeGreaterThan(0);
    expect(toCsv(e.columns, e.rows).split('\r\n')[0]).toBe('id,time,level,source,message');
  });
});
