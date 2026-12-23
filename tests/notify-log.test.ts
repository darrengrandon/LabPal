import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDb, type DB } from '@/server/db';
import { channels, events, monitorChannels, monitors, notifications } from '@/server/db/schema';
import { cleanError, lastPerChannel, listNotifications, pruneNotifications, recordNotification } from '@/server/notify/log';
import { deliver } from '@/server/notify/deliver';
import { pruneHistory } from '@/server/retention';
import { eq } from 'drizzle-orm';
import { parseCursor } from '@/lib/cursor';
import { notifyMonitor } from '@/server/monitor/runner';

let dir: string;
let db: DB;
let close: () => void;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'labpal-notify-'));
  const o = openDb(path.join(dir, 't.db'));
  db = o.db;
  close = () => o.sqlite.close();
});
afterEach(() => {
  close();
  fs.rmSync(dir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

function wire(type: 'webhook' | 'ntfy' | 'discord' = 'webhook', config: Record<string, unknown> = { url: 'http://10.0.0.9/x' }) {
  const m = db.insert(monitors).values({ name: 'Plex', type: 'http', config: JSON.stringify({ url: 'http://plex.lan' }), retries: 0, createdAt: 0 }).returning().get();
  const c = db.insert(channels).values({ name: 'Hook', type, config: JSON.stringify(config), enabled: true, createdAt: 0 }).returning().get();
  db.insert(monitorChannels).values({ monitorId: m.id, channelId: c.id }).run();
  return { m, c };
}
const msg = { kind: 'down' as const, monitorName: 'Plex', target: 'http://plex.lan', detail: 'timeout', time: 1 };

describe('demo mode', () => {
  it('a monitor alert never leaves the machine', async () => {
    vi.stubEnv('DEMO_MODE', 'true');
    const { m } = wire('ntfy', { serverUrl: 'https://ntfy.sh', topic: 'labpal-demo', token: '' });
    const fetchImpl = vi.fn(async () => new Response('ok'));
    await notifyMonitor(db, m.id, msg, fetchImpl as unknown as typeof fetch);
    expect(fetchImpl).not.toHaveBeenCalled();
    // ...and the attempt is on record as simulated.
    expect(db.select().from(notifications).all()).toMatchObject([{ kind: 'down', monitorName: 'Plex', channelName: 'Hook', outcome: 'simulated', httpStatus: null }]);
  });
});

describe('notification log', () => {
  it('records each monitor alert with channel, HTTP status and duration', async () => {
    const { m, c } = wire();
    const fetchImpl = vi.fn(async () => new Response(null, { status: 204 }));
    await notifyMonitor(db, m.id, msg, fetchImpl as unknown as typeof fetch);
    const [row] = db.select().from(notifications).all();
    expect(row).toMatchObject({ kind: 'down', monitorId: m.id, monitorName: 'Plex', channelId: c.id, channelName: 'Hook', channelType: 'webhook', outcome: 'sent', httpStatus: 204, error: null });
    expect(row!.durationMs).toBeGreaterThanOrEqual(0);
    expect(db.select().from(events).all().map((e) => e.message)).toContain('Alert (down: Plex) sent to Hook');
  });

  it('records failures with the HTTP status or the error, with secrets in URLs stripped', async () => {
    const { m } = wire('discord', { webhookUrl: 'https://discord.com/api/webhooks/123/SECRET' });
    await notifyMonitor(db, m.id, msg, (async () => new Response('no', { status: 404 })) as unknown as typeof fetch);
    await notifyMonitor(db, m.id, { ...msg, kind: 'up' }, (async () => {
      throw new Error('connect ECONNREFUSED for https://discord.com/api/webhooks/123/SECRET?x=1');
    }) as unknown as typeof fetch);
    const rows = listNotifications(db).items;
    expect(rows.map((r) => [r.kind, r.outcome, r.httpStatus, r.error])).toEqual([
      ['up', 'failed', null, 'connect ECONNREFUSED for https://discord.com/…'],
      ['down', 'failed', 404, 'HTTP 404'],
    ]);
    expect(JSON.stringify(rows)).not.toContain('SECRET');
  });

  it('a Test Alert is logged too, with or without a saved channel', async () => {
    const { c } = wire();
    const ok = (async () => new Response('ok')) as unknown as typeof fetch;
    await deliver(db, { id: c.id, type: 'webhook', config: { url: 'http://10.0.0.9/x' }, name: 'Hook' }, { kind: 'test', monitorName: 'Test', target: '', detail: '', time: 1, monitorId: null }, { fetchImpl: ok });
    await deliver(db, { id: null, type: 'webhook', config: { url: 'http://10.0.0.9/y' }, name: 'Draft' }, { kind: 'test', monitorName: 'Test', target: '', detail: '', time: 1, monitorId: null }, { fetchImpl: ok });
    expect(listNotifications(db).items.map((r) => [r.kind, r.monitorName, r.channelId, r.channelName])).toEqual([
      ['test', 'Test alert', null, 'Draft'],
      ['test', 'Test alert', c.id, 'Hook'],
    ]);
    expect(lastPerChannel(db).get(c.id)?.channelName).toBe('Hook');
  });

  it('keeps reading after the monitor or channel is deleted; filters and pages newest first', async () => {
    const { m, c } = wire();
    for (let i = 0; i < 5; i++) recordNotification(db, { ts: 1000 + i, kind: 'down', monitorId: m.id, monitorName: 'Plex', channel: { id: c.id, name: 'Hook', type: 'webhook' }, outcome: i % 2 ? 'failed' : 'sent' });
    const p1 = listNotifications(db, { limit: 2 });
    expect(p1.items.map((r) => r.ts)).toEqual([1004, 1003]);
    const p2 = listNotifications(db, { limit: 2, before: parseCursor(p1.next!) });
    expect(p2.items.map((r) => r.ts)).toEqual([1002, 1001]);
    expect(listNotifications(db, { outcome: 'failed' }).items).toHaveLength(2);
    db.delete(monitors).where(eq(monitors.id, m.id)).run();
    db.delete(channels).where(eq(channels.id, c.id)).run();
    const rows = listNotifications(db).items;
    expect(rows).toHaveLength(5);
    expect(rows.every((r) => r.monitorId === null && r.channelId === null && r.monitorName === 'Plex' && r.channelName === 'Hook')).toBe(true);
  });

  it('is pruned with the history retention', () => {
    for (const ts of [1, 2, 10_000_000_000_000]) recordNotification(db, { ts, kind: 'test', monitorId: null, monitorName: 'Test alert', channel: { id: null, name: 'x', type: 'webhook' }, outcome: 'sent' });
    expect(pruneNotifications(db, 3)).toBe(2);
    recordNotification(db, { ts: 5, kind: 'test', monitorId: null, monitorName: 'Test alert', channel: { id: null, name: 'x', type: 'webhook' }, outcome: 'sent' });
    expect(pruneHistory(db, 10_000_000_000_000, 7).notifications).toBe(1);
    expect(db.select().from(notifications).all()).toHaveLength(1);
  });

  it('cleanError: origins only, collapsed, capped', () => {
    expect(cleanError('bad https://x.example/a/b?token=1 and http://y.lan:8080/z')).toBe('bad https://x.example/… and http://y.lan:8080/…');
    expect(cleanError('a\n\t b')).toBe('a b');
    expect(cleanError('x'.repeat(400))!.length).toBe(300);
    expect(cleanError('')).toBeNull();
  });
});
