import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDb, type DB } from '@/server/db';
import { events, heartbeats, hosts, hostMetrics, monitors, notifications } from '@/server/db/schema';
import { listMonitors } from '@/server/queries';
import { RealDocker } from '@/server/docker/real';

const DAY = 86_400_000;

describe('query indexes & lean payloads', () => {
  let db: DB;
  let sqlite: ReturnType<typeof openDb>['sqlite'];

  beforeEach(() => {
    ({ db, sqlite } = openDb(':memory:'));
  });
  afterEach(() => sqlite.close());

  it('uses composite indexes for filtered events, filtered notifications, and per-host metrics', () => {
    const plan = (sqlText: string) =>
      (sqlite.prepare(`EXPLAIN QUERY PLAN ${sqlText}`).all() as { detail: string }[]).map((r) => r.detail).join(' | ');

    expect(plan("SELECT * FROM events WHERE source = 'monitor' ORDER BY ts DESC, id DESC LIMIT 100")).toContain('events_source_ts');
    expect(plan("SELECT * FROM events WHERE level = 'error' ORDER BY ts DESC, id DESC LIMIT 100")).toContain('events_level_ts');
    expect(plan("SELECT * FROM notifications WHERE outcome = 'failed' ORDER BY ts DESC, id DESC LIMIT 50")).toContain('notifications_outcome_ts');
    expect(plan("SELECT ts, cpu, mem, temp FROM host_metrics WHERE host_id = 'atlas' AND ts >= 1000 ORDER BY ts DESC LIMIT 60")).toContain('host_metrics_host_ts');
    expect(plan('SELECT id FROM monitors WHERE is_public = 1 AND enabled = 1')).toContain('monitors_public_enabled');
    expect(plan("SELECT id FROM monitors WHERE host_id = 'atlas'")).toContain('monitors_host');
  });

  it('listMonitors compact mode omits beats while keeping exact spark & uptime windows', () => {
    const now = Date.UTC(2026, 5, 15, 13, 37, 21);
    const id = db
      .insert(monitors)
      .values({ name: 'API', type: 'http', config: JSON.stringify({ url: 'http://lab.local' }), intervalSec: 60, timeoutMs: 5000, retries: 1, isPublic: true, enabled: true, createdAt: now - 31 * DAY })
      .returning()
      .get().id;
    db.insert(events).values({ ts: now, level: 'info', source: 'monitor', message: 'ok' }).run();
    db.insert(notifications).values({ ts: now, kind: 'test', monitorId: id, monitorName: 'API', channelId: null, channelName: 'hook', channelType: 'webhook', outcome: 'sent' }).run();
    db.insert(hosts).values({ id: 'h1', name: 'h1', archetype: 'minipc', source: 'local', createdAt: now }).run();
    db.insert(hostMetrics).values({ hostId: 'h1', ts: now, cpu: 10, mem: 20, temp: 40, rx: 0, tx: 0 }).run();

    const rows = Array.from({ length: 55 }, (_, i) => ({
      monitorId: id,
      ts: now - (55 - i) * 60_000,
      status: (i === 10 ? 'down' : 'up') as 'up' | 'down',
      latencyMs: 10 + i,
    }));
    db.insert(heartbeats).values(rows).run();

    const [full] = listMonitors(db, now);
    const [compact] = listMonitors(db, now, { includeBeats: false });
    expect(full!.beats).toHaveLength(55);
    expect(compact!.beats).toEqual([]);
    expect(compact!.uptime).toEqual(full!.uptime);
    expect(compact!.spark).toEqual(full!.spark);
  });
});

describe('RealDocker caching & deduplication', () => {
  it('listNames returns sorted container names without calling stats()', async () => {
    const docker = new RealDocker('/nonexistent/docker.sock');
    const listContainers = vi.fn(async () => [
      { Id: 'bbb222222222', Names: ['/zeta'], Image: 'img', State: 'running', Status: 'Up', Ports: [], Created: 1 },
      { Id: 'aaa111111111', Names: ['/alpha'], Image: 'img', State: 'running', Status: 'Up', Ports: [], Created: 1 },
    ]);
    const stats = vi.fn(async () => ({}));
    (docker as unknown as { d: unknown }).d = {
      listContainers,
      getContainer: () => ({ stats }),
    };

    const names = await docker.listNames();
    expect(names).toEqual(['alpha', 'zeta']);
    expect(stats).not.toHaveBeenCalled();

    // Cached on repeat calls within TTL
    const names2 = await docker.listNames();
    expect(names2).toEqual(['alpha', 'zeta']);
    expect(listContainers).toHaveBeenCalledTimes(1);
  });

  it('list() deduplicates concurrent calls into one Docker listing', async () => {
    const docker = new RealDocker('/nonexistent/docker.sock');
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const listContainers = vi.fn(async () => {
      await gate;
      return [{ Id: 'aaa111111111', Names: ['/app'], Image: 'img', State: 'exited', Status: 'Exited', Ports: [], Created: 1 }];
    });
    (docker as unknown as { d: unknown }).d = { listContainers };

    const p1 = docker.list();
    const p2 = docker.list();
    release();
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toEqual(r2);
    expect(listContainers).toHaveBeenCalledTimes(1);
  });
});
