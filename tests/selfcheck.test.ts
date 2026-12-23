import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compareVersions, parseVersion } from '@/lib/version';
import { openDb, type DB } from '@/server/db';
import { getSetting, setSetting } from '@/server/db/settings';
import { checkForUpdate, resetUpdateCache, runSelfCheck, VERSION } from '@/server/selfcheck';
import type { Runner } from '@/server/hosts/smart';

describe('versions', () => {
  it('parses and orders releases, pre-releases before their release', () => {
    expect(parseVersion('v1.6.0')).toEqual({ major: 1, minor: 6, patch: 0, pre: null });
    expect(parseVersion('1.6')).toBeNull();
    expect(compareVersions('1.6.0', '1.5.9')).toBe(1);
    expect(compareVersions('v1.5.0', '1.5.0')).toBe(0);
    expect(compareVersions('1.10.0', '1.9.0')).toBe(1);
    expect(compareVersions('2.0.0-rc.1', '2.0.0')).toBe(-1);
    expect(compareVersions('2.0.0', '2.0.0-rc.1')).toBe(1);
    expect(compareVersions('2.0.0-rc.1', '2.0.0-rc.2')).toBe(-1);
    expect(compareVersions('nightly', '1.0.0')).toBeNull();
  });
});

describe('self-check', () => {
  let dir: string;
  let db: DB;
  let close: () => void;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'labpal-self-'));
    vi.stubEnv('DATA_DIR', dir);
    vi.stubEnv('DEMO_MODE', '');
    vi.stubEnv('DOCKER_HOST', '');
    vi.stubEnv('DOCKER_SOCKET', path.join(dir, 'no-docker.sock'));
    const o = openDb(path.join(dir, 't.db'));
    db = o.db;
    close = () => o.sqlite.close();
    resetUpdateCache();
  });
  afterEach(() => {
    close();
    fs.rmSync(dir, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });
  const smartctl = (stdout: string, missing = false): Runner => async () => ({ code: 0, stdout, missing });
  const item = (r: Awaited<ReturnType<typeof runSelfCheck>>, id: string) => r.items.find((i) => i.id === id)!;

  it('reports every check: writes to the database, finds smartctl, flags what is missing', async () => {
    const r = await runSelfCheck(db, { now: () => 1234, run: smartctl('smartctl 7.4 2023-08-01 r5530 [x86_64-linux] (local build)\n'), statfs: () => ({ bavail: 50e9 / 4096, bsize: 4096 }) });
    expect(r.version).toBe(VERSION);
    expect(r.items.map((i) => i.id)).toEqual(['database', 'scheduler', 'smart', 'docker', 'retention']);
    expect(item(r, 'database')).toMatchObject({ level: 'ok', summary: 'Writable' });
    expect(item(r, 'database').detail).toContain('WAL journal');
    expect(getSetting(db, 'selfCheckAt')).toBe(1234);
    expect(item(r, 'smart')).toMatchObject({ level: 'ok', summary: 'smartctl 7.4' });
    expect(item(r, 'docker')).toMatchObject({ level: 'warn' });
    expect(item(r, 'docker').summary).toContain('no-docker.sock');
    // No runtime in a unit test: the scheduler is reported as not running.
    expect(item(r, 'scheduler')).toMatchObject({ level: 'error', summary: 'Not running' });
    expect(item(r, 'retention').level).toBe('info');
  });

  it('warns on low disk space and a missing smartctl; an unwritable database is a problem', async () => {
    const low = await runSelfCheck(db, { run: smartctl('', true), statfs: () => ({ bavail: 100, bsize: 4096 }) });
    expect(item(low, 'database')).toMatchObject({ level: 'warn' });
    expect(item(low, 'database').summary).toMatch(/only 0\.0 GB free/);
    expect(item(low, 'smart')).toMatchObject({ level: 'warn', summary: 'smartctl is not installed' });
    db.$client.pragma('query_only = ON');
    const ro = await runSelfCheck(db, { run: smartctl('', true) });
    expect(item(ro, 'database')).toMatchObject({ level: 'error', summary: 'Cannot write to the database' });
  });

  it('demo mode simulates hardware checks instead of reporting them missing', async () => {
    vi.stubEnv('DEMO_MODE', 'true');
    const r = await runSelfCheck(db, { run: smartctl('', true) });
    expect(item(r, 'smart').level).toBe('info');
    expect(item(r, 'docker').level).toBe('info');
  });
});

describe('release check', () => {
  let dir: string;
  let db: DB;
  let close: () => void;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'labpal-upd-'));
    vi.stubEnv('DEMO_MODE', '');
    const o = openDb(path.join(dir, 't.db'));
    db = o.db;
    close = () => o.sqlite.close();
    resetUpdateCache();
  });
  afterEach(() => {
    close();
    fs.rmSync(dir, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });
  const guard = async () => undefined;
  const gh = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch & ReturnType<typeof vi.fn>;

  it('is off unless turned on, and never asks in demo mode', async () => {
    const f = gh(200, { tag_name: 'v99.0.0' });
    expect(await checkForUpdate(db, { fetchImpl: f, guard })).toEqual({ state: 'off' });
    setSetting(db, 'updateCheck', true);
    vi.stubEnv('DEMO_MODE', 'true');
    expect(await checkForUpdate(db, { fetchImpl: f, guard })).toEqual({ state: 'demo', current: VERSION });
    expect(f).not.toHaveBeenCalled();
  });

  it('newer, same, or failed; cached for 6 hours unless forced', async () => {
    setSetting(db, 'updateCheck', true);
    const newer = gh(200, { tag_name: 'v99.0.0', html_url: 'https://github.com/darrengrandon/LabPal/releases/tag/v99.0.0' });
    expect(await checkForUpdate(db, { fetchImpl: newer, guard, now: () => 0 })).toMatchObject({ state: 'available', latest: '99.0.0', url: 'https://github.com/darrengrandon/LabPal/releases/tag/v99.0.0' });
    const call = (newer as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(call[0]).toBe('https://api.github.com/repos/darrengrandon/LabPal/releases/latest');
    expect(call[1].headers).toEqual({ accept: 'application/vnd.github+json', 'user-agent': 'LabPal' });
    const same = gh(200, { tag_name: `v${VERSION}`, html_url: 'https://evil.example/x' });
    expect(await checkForUpdate(db, { fetchImpl: same, guard, now: () => 1000 })).toMatchObject({ state: 'available' }); // cached
    expect(same).not.toHaveBeenCalled();
    expect(await checkForUpdate(db, { fetchImpl: same, guard, now: () => 2000, force: true })).toMatchObject({ state: 'current', latest: VERSION });
    expect(await checkForUpdate(db, { fetchImpl: gh(404, {}), guard, force: true })).toMatchObject({ state: 'failed', error: 'no published release yet' });
    expect(await checkForUpdate(db, { fetchImpl: gh(200, { tag_name: 'nightly' }), guard, force: true })).toMatchObject({ state: 'failed', error: 'the latest release has no version tag' });
    const boom = vi.fn(async () => {
      throw new Error('getaddrinfo ENOTFOUND api.github.com');
    }) as unknown as typeof fetch;
    expect(await checkForUpdate(db, { fetchImpl: boom, guard, force: true })).toMatchObject({ state: 'failed', error: 'getaddrinfo ENOTFOUND api.github.com' });
  });

  it('a release link outside the project repository is replaced by the releases page', async () => {
    setSetting(db, 'updateCheck', true);
    expect(await checkForUpdate(db, { fetchImpl: gh(200, { tag_name: 'v99.0.0', html_url: 'https://evil.example/x' }), guard, force: true })).toMatchObject({ url: 'https://github.com/darrengrandon/LabPal/releases' });
  });
});
