import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDb, type DB } from '@/server/db';
import { shared } from '@/server/global';
import { consumePairCode, consumePairToken, createPairToken, findValidPairCode, findValidPairToken, getPairStatus, PAIR_TTL_MS, prunePairTokens } from '@/server/discovery/pair';
import { renderPosixPairScript, renderPowerShellPairScript, resolvePairServerUrl } from '@/server/discovery/scripts';
import { upsertTelemetry } from '@/server/hosts/ingest';
import { hostStatus, STALE_MS } from '@/server/hosts/status';
import { detectArchetype } from '@/server/hosts/archetype';
import { chassisTypeName } from '@/server/hosts/hostfs';
import { describeBrowserDevice } from '@/lib/browser-device';
import { formatPairCode, normalizePairCode, PAIR_CODE_ALPHABET } from '@/lib/pair-code';
import { ingestSchema } from '@/lib/schemas';
import { GET as getShortPairScript } from '@/app/p/[code]/route';
import { POST as postBrowserPair } from '@/app/api/pair/browser/route';
import { hosts } from '@/server/db/schema';
import { eq } from 'drizzle-orm';

describe('pairing tokens', () => {
  let dir: string;
  let db: DB;
  let close: () => void;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'labpal-pair-'));
    const o = openDb(path.join(dir, 't.db'));
    db = o.db;
    close = () => o.sqlite.close();
  });

  afterEach(() => {
    close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('issues 10-minute single-use tokens and 6-char codes, tracks waiting/connected/expired states', () => {
    const t0 = 1_000_000;
    const { id, token, code, expiresAt } = createPairToken(db, { label: 'pi-garage', targetIp: '10.0.0.45' }, t0);
    expect(expiresAt).toBe(t0 + PAIR_TTL_MS);
    expect(PAIR_TTL_MS).toBe(10 * 60_000);
    expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
    for (const ch of code) expect(PAIR_CODE_ALPHABET).toContain(ch);
    expect(findValidPairToken(db, token, t0)).not.toBeNull();
    expect(findValidPairCode(db, code.toLowerCase(), t0)).not.toBeNull();
    expect(findValidPairCode(db, `${code.slice(0, 3)}-${code.slice(3)}`, t0)).not.toBeNull();
    expect(findValidPairToken(db, `${code.slice(0, 3)}-${code.slice(3)}`, t0)).not.toBeNull();
    expect(findValidPairToken(db, 'short', t0)).toBeNull();
    expect(getPairStatus(db, id, t0)).toMatchObject({ status: 'waiting', hostId: null, host: null });

    // Expired
    expect(findValidPairToken(db, token, expiresAt)).toBeNull();
    expect(findValidPairCode(db, code, expiresAt)).toBeNull();
    expect(getPairStatus(db, id, expiresAt)).toMatchObject({ status: 'expired' });

    // Consume once via token, reject second attempt via both token and code
    expect(consumePairToken(db, token, 'pi-garage', t0 + 5000)).toBe(true);
    expect(consumePairToken(db, token, 'pi-garage', t0 + 6000)).toBe(false);
    expect(consumePairCode(db, code, 'pi-garage', t0 + 6000)).toBe(false);
    expect(findValidPairToken(db, token, t0 + 6000)).toBeNull();
    expect(findValidPairCode(db, code, t0 + 6000)).toBeNull();

    // Upsert host so connected status includes host details
    upsertTelemetry(
      db,
      {
        hostId: 'pi-garage',
        name: 'pi-garage',
        archetype: 'sbc',
        model: 'Raspberry Pi 5 Model B Rev 1.0',
        os: 'Debian 12',
        arch: 'arm64',
        ip: '10.0.0.45',
        telemetry: { cpu: 5, memUsed: 100, memTotal: 1000, temp: 44, rx: 0, tx: 0, linkUp: true, uptimeSec: 60, load: 0.1, disks: [] },
      },
      'agent',
      t0 + 7000,
    );
    expect(getPairStatus(db, id, t0 + 8000)).toMatchObject({
      status: 'connected',
      hostId: 'pi-garage',
      host: { id: 'pi-garage', name: 'pi-garage', archetype: 'sbc', ip: '10.0.0.45' },
    });
    expect(getPairStatus(db, 'no-such-id', t0)).toBeNull();
  });

  it('short code helpers normalize case-insensitively and exclude ambiguous characters', () => {
    expect(normalizePairCode('a7k-9m2')).toBe('A7K9M2');
    expect(normalizePairCode('  a7k 9m2 ')).toBe('A7K9M2');
    expect(normalizePairCode('A7K9M0')).toBeNull();
    expect(normalizePairCode('A7K9MO')).toBeNull();
    expect(normalizePairCode('A7K9M1')).toBeNull();
    expect(normalizePairCode('A7K9MI')).toBeNull();
    expect(normalizePairCode('A7K9ML')).toBeNull();
    expect(normalizePairCode('ABC')).toBeNull();
    expect(formatPairCode('a7k9m2')).toBe('A7K-9M2');
  });

  it('consuming via short code also invalidates the paired long token', () => {
    const t0 = 1_000_000;
    const { token, code } = createPairToken(db, { label: 'tablet' }, t0);
    expect(consumePairCode(db, `${code.slice(0, 3)}-${code.slice(3)}`.toLowerCase(), 'tablet-1', t0 + 1000)).toBe(true);
    expect(findValidPairToken(db, token, t0 + 2000)).toBeNull();
    expect(findValidPairCode(db, code, t0 + 2000)).toBeNull();
  });

  it('GET /p/[code] serves POSIX and PowerShell scripts and rejects invalid or consumed codes', async () => {
    const dbSlot = shared('db', () => ({} as { open?: { db: DB; sqlite: unknown; file: string } }));
    const prevOpen = dbSlot.open;
    const prevEnv = process.env.DATA_DIR;
    process.env.DATA_DIR = dir;
    dbSlot.open = { db, sqlite: { close: () => undefined }, file: path.join(dir, 'labpal.db') };
    try {
      const { code } = createPairToken(db, { label: 'pi-mini' });
      const dashed = `${code.slice(0, 3)}-${code.slice(3)}`.toLowerCase();

      const posix = await getShortPairScript(new Request(`http://10.0.0.10:3000/p/${dashed}`), { params: Promise.resolve({ code: dashed }) });
      expect(posix.status).toBe(200);
      expect(posix.headers.get('content-type')).toContain('text/x-shellscript');
      const posixBody = await posix.text();
      expect(posixBody).toContain(`AUTH_KEY="${code}"`);

      const win = await getShortPairScript(new Request(`http://10.0.0.10:3000/p/${code}?os=windows`), { params: Promise.resolve({ code }) });
      expect(win.status).toBe(200);
      expect(await win.text()).toContain(`$AuthKey = '${code}'`);

      const bad = await getShortPairScript(new Request('http://10.0.0.10:3000/p/BAD000'), { params: Promise.resolve({ code: 'BAD000' }) });
      expect(bad.status).toBe(404);

      expect(consumePairCode(db, code, 'pi-mini')).toBe(true);
      const used = await getShortPairScript(new Request(`http://10.0.0.10:3000/p/${code}`), { params: Promise.resolve({ code }) });
      expect(used.status).toBe(404);
    } finally {
      process.env.DATA_DIR = prevEnv;
      dbSlot.open = prevOpen;
      shared('limiters', () => new Map()).clear();
      vi.restoreAllMocks();
    }
  });

  it('POST /api/pair/browser registers devices, deduplicates hostIds, and consumes codes once', async () => {
    const dbSlot = shared('db', () => ({} as { open?: { db: DB; sqlite: unknown; file: string } }));
    const prevOpen = dbSlot.open;
    const prevEnv = process.env.DATA_DIR;
    process.env.DATA_DIR = dir;
    dbSlot.open = { db, sqlite: { close: () => undefined }, file: path.join(dir, 'labpal.db') };
    try {
      const p1 = createPairToken(db, { label: 'My Phone' });
      const res1 = await postBrowserPair(
        new Request('http://10.0.0.10:3000/api/pair/browser', {
          method: 'POST',
          headers: { 'content-type': 'application/json', host: '10.0.0.10:3000', origin: 'http://10.0.0.10:3000' },
          body: JSON.stringify({
            code: `${p1.code.slice(0, 3)}-${p1.code.slice(3)}`.toLowerCase(),
            userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X)',
            platform: 'iPhone',
            screenWidth: 390,
            screenHeight: 844,
            timezone: 'America/Chicago',
            hardwareConcurrency: 6,
          }),
        }),
        {},
      );
      expect(res1.status).toBe(200);
      const body1 = (await res1.json()) as { ok: true; hostId: string; host: { name: string; os: string; archetype: string; model: string } };
      expect(body1.ok).toBe(true);
      expect(body1.host.name).toBe('My Phone');
      expect(body1.host.os).toBe('iOS 18.2');
      expect(body1.host.archetype).toBe('sbc');
      expect(db.select().from(hosts).where(eq(hosts.id, body1.hostId)).get()).toBeDefined();

      // Reusing consumed code returns 404
      const reused = await postBrowserPair(
        new Request('http://10.0.0.10:3000/api/pair/browser', {
          method: 'POST',
          headers: { 'content-type': 'application/json', host: '10.0.0.10:3000', origin: 'http://10.0.0.10:3000' },
          body: JSON.stringify({ code: p1.code }),
        }),
        {},
      );
      expect(reused.status).toBe(404);

      // Linking a second device with the same display name gets a distinct hostId
      const p2 = createPairToken(db);
      const res2 = await postBrowserPair(
        new Request('http://10.0.0.10:3000/api/pair/browser', {
          method: 'POST',
          headers: { 'content-type': 'application/json', host: '10.0.0.10:3000', origin: 'http://10.0.0.10:3000' },
          body: JSON.stringify({
            code: p2.code,
            displayName: 'My Phone',
            userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9 Build/AP3A) Mobile',
            uaModel: 'Pixel 9',
            uaMobile: true,
          }),
        }),
        {},
      );
      expect(res2.status).toBe(200);
      const body2 = (await res2.json()) as { hostId: string; host: { model: string } };
      expect(body2.hostId).not.toBe(body1.hostId);
      expect(body2.host.model).toContain('Pixel 9');

      // Invalid body returns 400
      const bad = await postBrowserPair(
        new Request('http://10.0.0.10:3000/api/pair/browser', {
          method: 'POST',
          headers: { 'content-type': 'application/json', host: '10.0.0.10:3000', origin: 'http://10.0.0.10:3000' },
          body: JSON.stringify({}),
        }),
        {},
      );
      expect(bad.status).toBe(400);
    } finally {
      process.env.DATA_DIR = prevEnv;
      dbSlot.open = prevOpen;
      shared('limiters', () => new Map()).clear();
    }
  });

  it('ingestSchema supports archetype: auto with chassisType for paired hosts', () => {
    const parsed = ingestSchema.parse({
      hostId: 'optiplex-box',
      name: 'optiplex-box',
      chassisType: '35',
      model: 'Dell Inc. OptiPlex 3060',
      os: 'Ubuntu 24.04',
      arch: 'x86_64',
      ip: '10.0.0.55',
      telemetry: { cpu: 0, memUsed: 100, memTotal: 1000, temp: null, rx: 0, tx: 0, linkUp: true, uptimeSec: 120, load: null, disks: [] },
    });
    expect(parsed.archetype).toBe('auto');
    expect(detectArchetype({ model: parsed.model, chassisType: chassisTypeName(parsed.chassisType), arch: parsed.arch, hostname: parsed.name })).toBe('minipc');
  });
});

describe('pairing script renderers', () => {
  const token = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ012345';

  it('renders a valid POSIX shell script with real hardware probes and safe escaping', () => {
    const script = renderPosixPairScript({ serverUrl: 'http://10.0.0.10:3000', token });
    expect(script).toContain('#!/bin/sh');
    expect(script).toContain('/api/ingest');
    expect(script).toContain(`Authorization: Bearer $AUTH_KEY`);
    expect(script).toContain(token);
    expect(script).toContain('/sys/class/dmi/id/sys_vendor');
    expect(script).toContain('/proc/meminfo');
    expect(script).toContain('peer.mjs');
    // Verify shell syntax directly with `sh -n`.
    execFileSync('sh', ['-n'], { input: script });
  });

  it('renders a PowerShell script targeting Windows CIM classes', () => {
    const ps = renderPowerShellPairScript({ serverUrl: 'https://labpal.local:3000', token });
    expect(ps).toContain('Get-CimInstance Win32_ComputerSystem');
    expect(ps).toContain('Get-CimInstance Win32_SystemEnclosure');
    expect(ps).toContain('Invoke-RestMethod');
    expect(ps).toContain('/api/ingest');
    expect(ps).toContain(token);
  });

  it('rejects unsafe serverUrl or token values to prevent command injection', () => {
    expect(() => renderPosixPairScript({ serverUrl: 'http://x;id', token })).toThrow();
    expect(() => renderPosixPairScript({ serverUrl: 'http://10.0.0.1:3000', token: 'bad token' })).toThrow();
    expect(() => renderPowerShellPairScript({ serverUrl: "http://x';rm", token })).toThrow();
  });

  it('prunePairTokens removes only expired rows past the grace window', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'labpal-prune-'));
    const o = openDb(path.join(dir, 't.db'));
    try {
      const t0 = 10_000_000;
      const old = createPairToken(o.db, { label: 'old' }, t0);
      const later = t0 + 2_000_000; // within grace window (expired 23 min ago)
      const fresh = createPairToken(o.db, { label: 'fresh' }, later);
      expect(getPairStatus(o.db, old.id, later)).not.toBeNull();
      const afterGrace = t0 + 7_200_000;
      const removed = prunePairTokens(o.db, afterGrace, 3_600_000);
      expect(removed).toBe(2); // both old and fresh are past grace at afterGrace
      expect(getPairStatus(o.db, old.id, afterGrace)).toBeNull();
      expect(getPairStatus(o.db, fresh.id, afterGrace)).toBeNull();

      // Active token is retained while expired token is pruned
      const stale = createPairToken(o.db, { label: 'stale' }, afterGrace);
      const activeAt = afterGrace + 5_000_000; // stale expired ~73 min ago
      const active = createPairToken(o.db, { label: 'active' }, afterGrace + 2_000_000);
      expect(prunePairTokens(o.db, activeAt, 3_600_000)).toBe(1);
      expect(getPairStatus(o.db, stale.id, activeAt)).toBeNull();
      expect(getPairStatus(o.db, active.id, activeAt)).not.toBeNull();
    } finally {
      o.sqlite.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('resolvePairServerUrl respects proxy headers, RFC 7239 Forwarded, and never emits 0.0.0.0', () => {
    expect(
      resolvePairServerUrl(
        new Request('http://localhost:3000/api/pair', {
          headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'labpal.tailnet.ts.net:443' },
        }),
      ),
    ).toBe('https://labpal.tailnet.ts.net');
    expect(
      resolvePairServerUrl(
        new Request('http://127.0.0.1:3000/api/pair', {
          headers: { forwarded: 'for=10.0.0.5;proto=https;host="lab.example.com:8443"' },
        }),
      ),
    ).toBe('https://lab.example.com:8443');
    expect(
      resolvePairServerUrl(
        new Request('http://localhost:3000/api/pair', {
          headers: { host: '192.168.1.20:80' },
        }),
      ),
    ).toBe('http://192.168.1.20');
    expect(
      resolvePairServerUrl(
        new Request('http://0.0.0.0:3000/api/pair', {
          headers: { 'x-forwarded-host': 'evil;id' },
        }),
        { fallbackIp: '10.0.0.42' },
      ),
    ).toBe('http://10.0.0.42:3000');
  });

  it('POSIX json_esc and clean_dmi handle quotes, backslashes, control chars, $(...), and OEM junk safely', () => {
    const script = renderPosixPairScript({ serverUrl: 'http://10.0.0.10:3000', token });
    expect(script).toContain('clean_dmi()');
    const jsonEscFn = /json_esc\(\) \{[\s\S]*?\n\}/.exec(script)?.[0];
    const cleanDmiFn = /clean_dmi\(\) \{[\s\S]*?\n\}/.exec(script)?.[0];
    expect(jsonEscFn).toBeTruthy();
    expect(cleanDmiFn).toBeTruthy();
    const tricky = 'my "box" \\ $(id) `uname`\n\t\x07';
    const escaped = execFileSync('sh', ['-c', `${jsonEscFn}\njson_esc "$1"`, '--', tricky], { encoding: 'utf8' });
    const parsed = JSON.parse(`{"v":"${escaped}"}`) as { v: string };
    expect(parsed.v).toContain('my "box" \\ $(id) `uname`');
    expect(parsed.v).not.toContain('uid=');
    expect(execFileSync('sh', ['-c', `${cleanDmiFn}\nclean_dmi "$1"`, '--', 'To Be Filled By O.E.M.'], { encoding: 'utf8' })).toBe('');
    expect(execFileSync('sh', ['-c', `${cleanDmiFn}\nclean_dmi "$1"`, '--', 'Default string'], { encoding: 'utf8' })).toBe('');
    expect(execFileSync('sh', ['-c', `${cleanDmiFn}\nclean_dmi "$1"`, '--', 'OptiPlex 3060'], { encoding: 'utf8' })).toBe('OptiPlex 3060');

    const ps = renderPowerShellPairScript({ serverUrl: 'http://10.0.0.10:3000', token });
    expect(ps).toContain('Win32_BaseBoard');
    expect(ps).toContain('Clean-Dmi');
  });

  it('hostStatus treats stale one-shot snapshot hosts calmly as up instead of down', () => {
    const now = 10_000_000;
    const old = now - 2 * 3_600_000;
    const baseTel = { cpu: 5, memUsed: 100, memTotal: 1000, temp: null, rx: 0, tx: 0, linkUp: true, uptimeSec: 60, load: null, disks: [] };
    expect(hostStatus(baseTel, now - STALE_MS - 1000, [], now)).toBe('down');
    expect(hostStatus({ ...baseTel, snapshot: true }, old, [], now)).toBe('up');
    expect(hostStatus({ ...baseTel, snapshot: true }, old, ['down'], now)).toBe('degraded');
    expect(hostStatus(null, old, [], now)).toBe('down');
  });
});

describe('browser device fact classifier', () => {
  const base = {
    userAgent: '',
    platform: '',
    uaModel: '',
    uaPlatform: '',
    uaPlatformVersion: '',
    uaArch: '',
    uaMobile: null,
    screenWidth: 1280,
    screenHeight: 800,
    pixelRatio: 2,
    maxTouchPoints: 0,
    hardwareConcurrency: 8,
    deviceMemoryGb: 8,
    timezone: 'UTC',
    language: 'en-US',
  };

  it('classifies iPhone, iPad (incl. MacIntel + touch), Android phone/tablet, macOS, Windows, and Linux', () => {
    expect(describeBrowserDevice({ ...base, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)', maxTouchPoints: 5, screenWidth: 390, screenHeight: 844 })).toMatchObject({
      deviceClass: 'phone',
      deviceLabel: 'Apple iPhone',
      os: 'iOS 18.1',
      archetype: 'sbc',
      screen: '390×844',
    });
    expect(describeBrowserDevice({ ...base, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 5 })).toMatchObject({
      deviceClass: 'tablet',
      deviceLabel: 'Apple iPad',
      os: 'iPadOS',
      archetype: 'sbc',
    });
    expect(describeBrowserDevice({ ...base, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/UQ1A) Mobile', uaMobile: null })).toMatchObject({
      deviceClass: 'phone',
      deviceLabel: 'Pixel 8',
      os: 'Android 14',
      archetype: 'sbc',
    });
    expect(describeBrowserDevice({ ...base, userAgent: 'Mozilla/5.0 (Linux; Android 14; K) Mobile', uaModel: 'SM-S928U', uaMobile: true })).toMatchObject({
      deviceClass: 'phone',
      deviceLabel: 'SM-S928U',
      os: 'Android 14',
    });
    expect(describeBrowserDevice({ ...base, userAgent: 'Mozilla/5.0 (Linux; Android 14; K)', uaMobile: false })).toMatchObject({
      deviceClass: 'tablet',
      deviceLabel: 'Android tablet',
    });
    expect(describeBrowserDevice({ ...base, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7)', platform: 'MacIntel' })).toMatchObject({
      deviceClass: 'desktop',
      deviceLabel: 'Apple Mac',
      os: 'macOS 14.7',
      archetype: 'tower',
    });
    expect(describeBrowserDevice({ ...base, userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', uaPlatform: 'Windows', uaPlatformVersion: '15.0.0' })).toMatchObject({
      deviceClass: 'desktop',
      deviceLabel: 'Windows PC',
      os: 'Windows 11',
      arch: 'x86_64',
    });
    expect(describeBrowserDevice({ ...base, userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' })).toMatchObject({
      deviceClass: 'desktop',
      deviceLabel: 'Linux device',
      os: 'Linux',
      arch: 'x86_64',
    });
  });
});
