import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { alertDecision, inWindow, isQuiet, isTimeZone, localMinutes, QUIET_DEFAULT, type AlertState } from '@/lib/alerting';
import { monitorInput, quietHoursInput } from '@/lib/schemas';
import { openDb, type DB } from '@/server/db';
import { channels, monitorChannels, monitors, notifications } from '@/server/db/schema';
import { setSetting } from '@/server/db/settings';
import { runMonitor } from '@/server/monitor/runner';
import { alertText } from '@/server/notify/dispatch';
import { kumaToConfig } from '@/server/backup/kuma';
import { exportConfig, importConfig } from '@/server/backup/config';

// 2026-12-23 is a Wednesday; 23:30 UTC is 00:30 the next day in Berlin (UTC+1 in winter).
const at = (hhmm: string) => Date.UTC(2026, 11, 23, Number(hhmm.slice(0, 2)), Number(hhmm.slice(3)));

describe('quiet hours windows', () => {
  it('local time follows the zone, daylight saving included', () => {
    expect(localMinutes(at('23:30'), 'UTC')).toBe(23 * 60 + 30);
    expect(localMinutes(at('23:30'), 'Europe/Berlin')).toBe(30);
    expect(localMinutes(Date.UTC(2026, 6, 1, 12), 'Europe/Berlin')).toBe(14 * 60); // summer: UTC+2
    expect(localMinutes(at('12:00'), 'Asia/Kolkata')).toBe(17 * 60 + 30);
  });
  it('same-day and over-midnight windows; start is inside, end is not; equal bounds are empty', () => {
    expect(inWindow(at('09:00'), '09:00', '17:00', 'UTC')).toBe(true);
    expect(inWindow(at('17:00'), '09:00', '17:00', 'UTC')).toBe(false);
    expect(inWindow(at('23:00'), '22:00', '07:00', 'UTC')).toBe(true);
    expect(inWindow(at('03:00'), '22:00', '07:00', 'UTC')).toBe(true);
    expect(inWindow(at('07:00'), '22:00', '07:00', 'UTC')).toBe(false);
    expect(inWindow(at('12:00'), '22:00', '07:00', 'UTC')).toBe(false);
    expect(inWindow(at('12:00'), '08:00', '08:00', 'UTC')).toBe(false);
    expect(inWindow(at('23:30'), '00:00', '06:00', 'Europe/Berlin')).toBe(true);
  });
  it('a monitor inherits, opts out, or uses its own window in the global zone', () => {
    const g = { enabled: true, start: '22:00', end: '07:00', timeZone: 'UTC' };
    expect(isQuiet(at('23:00'), g, { mode: 'inherit' })).toBe(true);
    expect(isQuiet(at('23:00'), { ...g, enabled: false }, { mode: 'inherit' })).toBe(false);
    expect(isQuiet(at('23:00'), g, { mode: 'off' })).toBe(false);
    expect(isQuiet(at('12:30'), { ...g, enabled: false }, { mode: 'custom', start: '12:00', end: '13:00' })).toBe(true);
    expect(isQuiet(at('23:00'), g, { mode: 'custom', start: '12:00', end: '13:00' })).toBe(false);
  });
  it('validates times and zones', () => {
    expect(isTimeZone('Europe/Berlin')).toBe(true);
    expect(isTimeZone('Mars/Olympus')).toBe(false);
    expect(isTimeZone('')).toBe(false);
    expect(quietHoursInput.safeParse({ enabled: true, start: '22:00', end: '07:00', timeZone: 'UTC' }).success).toBe(true);
    for (const bad of [{ start: '24:00' }, { end: '7:00' }, { timeZone: 'Nowhere/Land' }]) expect(quietHoursInput.safeParse({ ...QUIET_DEFAULT, ...bad }).success).toBe(false);
    expect(monitorInput.safeParse({ name: 'x', type: 'ping', config: { host: 'a.lan' }, quiet: { mode: 'custom', start: '22:00', end: 'late' } }).success).toBe(false);
    expect(monitorInput.safeParse({ name: 'x', type: 'ping', config: { host: 'a.lan' }, renotifyMin: -1 }).success).toBe(false);
  });
});

describe('alertDecision', () => {
  const base: AlertState = { status: 'up', transition: null, alerted: null, lastAlertAt: null, renotifyMin: 0, quiet: false, now: 1_000_000 };
  const d = (o: Partial<AlertState>) => alertDecision({ ...base, ...o });
  it('sends transitions outside quiet hours; a recovery only after a down went out', () => {
    expect(d({ status: 'down', transition: 'down' })).toEqual({ send: 'down', suppress: null });
    expect(d({ status: 'up', transition: 'up', alerted: 'down' })).toEqual({ send: 'up', suppress: null });
    expect(d({ status: 'up', transition: 'up', alerted: 'up' })).toEqual({ send: null, suppress: null });
    expect(d({ status: 'up' })).toEqual({ send: null, suppress: null });
    expect(d({ status: 'maintenance', alerted: 'down' })).toEqual({ send: null, suppress: null });
  });
  it('holds transitions in quiet hours, then sends the state that changed once they end', () => {
    expect(d({ quiet: true, status: 'down', transition: 'down' })).toEqual({ send: null, suppress: 'down' });
    expect(d({ quiet: true, status: 'up', transition: 'up', alerted: 'down' })).toEqual({ send: null, suppress: 'up' });
    expect(d({ quiet: true, status: 'down', alerted: 'up' })).toEqual({ send: null, suppress: null }); // only recorded once
    expect(d({ status: 'down', alerted: 'up' })).toEqual({ send: 'down', suppress: null }); // quiet over, still down
    expect(d({ status: 'up', alerted: 'down' })).toEqual({ send: 'up', suppress: null }); // recovered after a down went out
    expect(d({ status: 'up', alerted: 'up' })).toEqual({ send: null, suppress: null }); // down and up both held: nothing to tell
  });
  it('reminds while down at the interval from the last alert, never in quiet hours', () => {
    const down = { status: 'down' as const, alerted: 'down' as const, renotifyMin: 30, lastAlertAt: base.now - 30 * 60_000 };
    expect(d(down)).toEqual({ send: 'reminder', suppress: null });
    expect(d({ ...down, lastAlertAt: base.now - 29 * 60_000 })).toEqual({ send: null, suppress: null });
    expect(d({ ...down, renotifyMin: 0 })).toEqual({ send: null, suppress: null });
    expect(d({ ...down, quiet: true })).toEqual({ send: null, suppress: null });
  });
});

describe('alert text', () => {
  const m = { kind: 'down' as const, monitorName: 'Plex', target: 'http://plex.lan', detail: 'timeout', time: at('09:00') };
  it('reminders say "still down"; held alerts say so', () => {
    expect(alertText({ ...m, reminder: true }).title).toBe('[STILL DOWN] Plex');
    expect(alertText({ ...m, reminder: true }).body).toMatch(/^Plex is still DOWN\./);
    expect(alertText({ ...m, held: true }).body).toContain('Held during quiet hours.');
    expect(alertText(m)).toEqual({ title: '[DOWN] Plex', body: 'Plex is DOWN. Target: http://plex.lan. timeout. 2026-12-23 09:00:00 UTC' });
  });
});

describe('runner: quiet hours and reminders end to end', () => {
  let dir: string;
  let db: DB;
  let close: () => void;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'labpal-alerting-'));
    const o = openDb(path.join(dir, 't.db'));
    db = o.db;
    close = () => o.sqlite.close();
  });
  afterEach(() => {
    close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function setup(extra: Partial<typeof monitors.$inferInsert> = {}) {
    const m = db.insert(monitors).values({ name: 'Plex', type: 'http', config: JSON.stringify({ url: 'http://plex.lan' }), retries: 0, createdAt: 0, ...extra }).returning().get();
    const c = db.insert(channels).values({ name: 'Hook', type: 'webhook', config: JSON.stringify({ url: 'http://10.0.0.9/hook' }), enabled: true, createdAt: 0 }).returning().get();
    db.insert(monitorChannels).values({ monitorId: m.id, channelId: c.id }).run();
    const sent: { event: string; reminder?: boolean; held?: boolean }[] = [];
    const fetchImpl = vi.fn(async (_u: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return new Response('ok');
    }) as unknown as typeof fetch;
    const run = (hhmm: string, ok: boolean, now = at(hhmm)) =>
      runMonitor(db, db.select().from(monitors).where(eq(monitors.id, m.id)).get()!, { check: async () => ({ ok, latencyMs: ok ? 5 : null, message: ok ? 'HTTP 200' : 'HTTP 503' }), now: () => now, fetchImpl });
    const log = () => db.select().from(notifications).all().map((n) => `${n.kind}:${n.outcome}`);
    return { m, sent, run, log };
  }

  it('a night outage is held, then announced when quiet hours end; the recovery follows normally', async () => {
    setSetting(db, 'quietHours', { enabled: true, start: '22:00', end: '07:00', timeZone: 'UTC' });
    const { sent, run, log } = setup();
    await run('21:00', true);
    await run('23:00', false); // down at night: held
    expect(sent).toEqual([]);
    expect(log()).toEqual(['down:suppressed']);
    await run('03:00', false); // still quiet: nothing more
    await run('07:00', false); // quiet over, still down: the held alert goes out
    expect(sent).toMatchObject([{ event: 'down', held: true }]);
    await run('07:05', false);
    expect(sent).toHaveLength(1);
    await run('08:00', true);
    expect(sent.map((s) => s.event)).toEqual(['down', 'up']);
    expect(log()).toEqual(['down:suppressed', 'down:sent', 'up:sent']);
  });

  it('an outage that starts and ends inside quiet hours is recorded but never announced', async () => {
    setSetting(db, 'quietHours', { enabled: true, start: '22:00', end: '07:00', timeZone: 'UTC' });
    const { sent, run, log } = setup();
    await run('21:00', true);
    await run('23:00', false);
    await run('23:30', true);
    await run('08:00', true);
    expect(sent).toEqual([]);
    expect(log()).toEqual(['down:suppressed']);
  });

  it('a monitor that opts out always alerts; reminders repeat while down', async () => {
    setSetting(db, 'quietHours', { enabled: true, start: '22:00', end: '07:00', timeZone: 'UTC' });
    const { sent, run, log } = setup({ quiet: JSON.stringify({ mode: 'off' }), renotifyMin: 60 });
    await run('22:30', true);
    await run('23:00', false);
    await run('23:30', false);
    await run('00:00', false, at('00:00') + 86_400_000); // next day 00:00: 60 min after the alert
    await run('00:10', false, at('00:10') + 86_400_000);
    expect(sent.map((s) => `${s.event}${s.reminder ? ':reminder' : ''}`)).toEqual(['down', 'down:reminder']);
    expect(log()).toEqual(['down:sent', 'reminder:sent']);
  });

  it('quiet hours and reminders survive the configuration file', () => {
    setSetting(db, 'quietHours', { enabled: true, start: '23:00', end: '06:30', timeZone: 'Europe/Berlin' });
    setup({ quiet: JSON.stringify({ mode: 'custom', start: '01:00', end: '05:00' }), renotifyMin: 120 });
    const file = exportConfig(db);
    expect(file.monitors[0]).toMatchObject({ quiet: { mode: 'custom', start: '01:00', end: '05:00' }, renotifyMin: 120 });
    expect(file.settings).toMatchObject({ quietHours: { timeZone: 'Europe/Berlin' } });
    db.delete(monitors).run();
    setSetting(db, 'quietHours', QUIET_DEFAULT);
    importConfig(db, file, {});
    expect(exportConfig(db).monitors[0]).toMatchObject({ quiet: { mode: 'custom' }, renotifyMin: 120 });
    expect(exportConfig(db).settings.quietHours).toEqual({ enabled: true, start: '23:00', end: '06:30', timeZone: 'Europe/Berlin' });
  });

  it("Kuma's resend interval (heartbeats) becomes minutes", () => {
    const { config } = kumaToConfig({ monitorList: [{ name: 'a', type: 'ping', hostname: 'a.lan', interval: 60, resendInterval: 30 }, { name: 'b', type: 'ping', hostname: 'b.lan', interval: 20, resendInterval: 1 }, { name: 'c', type: 'ping', hostname: 'c.lan' }] });
    expect((config.monitors ?? []).map((m) => m.renotifyMin)).toEqual([30, 1, 0]);
  });
});
