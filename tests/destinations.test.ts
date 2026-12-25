import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  destinationBlockReason,
  formatDestinationPath,
  parseStorageRootsEnv,
  pushRecentDestination,
  type StorageDestination,
} from '@/lib/destinations';

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'labpal-dest-'));
const primary = path.join(base, 'primary');
const rwRoot = path.join(base, 'rw-root');
const roRoot = path.join(base, 'ro-root');
const chmodRoRoot = path.join(base, 'chmod-ro-root');
const missingRoot = path.join(base, 'unmounted-bay');
const dockDir = path.join(base, 'dock');
const dockBay = path.join(dockDir, 'USB-Bay-1');
const outsideDir = path.join(base, 'outside');
const dataDir = path.join(base, 'data');

const ORIG_ENV = {
  DEMO_MODE: process.env.DEMO_MODE,
  DATA_DIR: process.env.DATA_DIR,
  STORAGE_ROOT: process.env.STORAGE_ROOT,
  STORAGE_ROOTS: process.env.STORAGE_ROOTS,
  STORAGE_DOCK_DIR: process.env.STORAGE_DOCK_DIR,
  LABPAL_NO_BACKGROUND: process.env.LABPAL_NO_BACKGROUND,
};

type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;
let listDests: () => StorageDestination[];
let resolveDest: (id?: string | null, opts?: { requireWritable?: boolean }) => { dest: StorageDestination; absRoot: string };
let destRoute: Handler;
let listRoute: Handler;
let rawRoute: Handler;
let opRoute: Handler;
let bulkRoute: Handler;
let upInit: Handler;
let upPut: Handler;
let upDone: Handler;

const ctx = (params: Record<string, string> = {}) => ({ params: Promise.resolve(params) });
const get = (h: Handler, q: Record<string, string> = {}) =>
  h(new Request(`http://lab.local/api/x?${new URLSearchParams(q)}`), ctx());
const post = (h: Handler, body: unknown, params: Record<string, string> = {}) =>
  h(
    new Request('http://lab.local/api/x', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
    }),
    ctx(params),
  );

beforeAll(async () => {
  fs.mkdirSync(primary, { recursive: true });
  fs.mkdirSync(rwRoot, { recursive: true });
  fs.mkdirSync(roRoot, { recursive: true });
  fs.mkdirSync(chmodRoRoot, { recursive: true });
  fs.mkdirSync(dockBay, { recursive: true });
  fs.mkdirSync(outsideDir, { recursive: true });
  fs.writeFileSync(path.join(outsideDir, 'secret.txt'), 'OUTSIDE-SECRET');
  fs.writeFileSync(path.join(roRoot, 'snapshot.txt'), 'READ-ONLY-DATA');
  fs.writeFileSync(path.join(rwRoot, 'hello.txt'), 'RW-DATA');
  // Symlink inside dockDir pointing outside MUST be excluded from listDestinations.
  fs.symlinkSync(outsideDir, path.join(dockDir, 'escape-dock'));
  // Symlink inside rwRoot pointing outside MUST be refused by jail.
  fs.symlinkSync(path.join(outsideDir, 'secret.txt'), path.join(rwRoot, 'escape-link.txt'));
  // Symlink inside rwRoot pointing into roRoot (cross-root escape) MUST be refused.
  fs.symlinkSync(path.join(roRoot, 'snapshot.txt'), path.join(rwRoot, 'cross-root.txt'));
  // Dangling symlink pointing outside MUST be refused.
  fs.symlinkSync(path.join(outsideDir, 'never.txt'), path.join(rwRoot, 'dangle.txt'));
  // Unwritable directory (skip assertion if running as root).
  fs.chmodSync(chmodRoRoot, 0o555);

  Object.assign(process.env, {
    DEMO_MODE: 'true',
    DATA_DIR: dataDir,
    STORAGE_ROOT: primary,
    STORAGE_ROOTS: `Scratch RW=${rwRoot}:rw,Archive=${roRoot}:ro,PermRO=${chmodRoRoot},Bay2=${missingRoot}`,
    STORAGE_DOCK_DIR: dockDir,
    LABPAL_NO_BACKGROUND: '1',
  });

  const destMod = await import('@/server/files/destinations');
  listDests = destMod.listDestinations;
  resolveDest = destMod.resolveDestination;
  destRoute = (await import('@/app/api/files/destinations/route')).GET as unknown as Handler;
  listRoute = (await import('@/app/api/files/list/route')).GET as unknown as Handler;
  rawRoute = (await import('@/app/api/files/raw/route')).GET as unknown as Handler;
  opRoute = (await import('@/app/api/files/op/route')).POST as unknown as Handler;
  bulkRoute = (await import('@/app/api/files/bulk/route')).POST as unknown as Handler;
  upInit = (await import('@/app/api/files/upload/route')).POST as unknown as Handler;
  upPut = (await import('@/app/api/files/upload/[id]/route')).PUT as unknown as Handler;
  upDone = (await import('@/app/api/files/upload/[id]/complete/route')).POST as unknown as Handler;
});

afterAll(() => {
  try {
    fs.chmodSync(chmodRoRoot, 0o755);
  } catch {
    // ignore
  }
  for (const [k, v] of Object.entries(ORIG_ENV)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(base, { recursive: true, force: true });
});

describe('pure destination helpers', () => {
  it('parses STORAGE_ROOTS with labels, :ro/:rw modes, deduplicated ids, and ignores relative paths', () => {
    const parsed = parseStorageRootsEnv(
      [
        'USB Dock=/mnt/dock/usb:rw',
        '/mnt/archive:ro',
        'Archive=/mnt/archive-2:RO',
        'relative/path',
        'WinDrive=C:\\Media:ro',
      ].join(','),
    );
    expect(parsed).toEqual([
      { id: 'root-usb-dock', label: 'USB Dock', rawPath: '/mnt/dock/usb', readOnly: false },
      { id: 'root-archive', label: 'archive', rawPath: '/mnt/archive', readOnly: true },
      { id: 'root-archive-2', label: 'Archive', rawPath: '/mnt/archive-2', readOnly: true },
      { id: 'root-windrive', label: 'WinDrive', rawPath: 'C:\\Media', readOnly: true },
    ]);
  });

  it('formats destination paths and returns clear blocking messages', () => {
    expect(formatDestinationPath('USB Dock', '')).toBe('USB Dock /');
    expect(formatDestinationPath('USB Dock', '/Captures/2026/')).toBe('USB Dock / Captures/2026');
    const ready: StorageDestination = {
      id: 'd1', label: 'USB', kind: 'dock', mountPath: '/mnt/usb', mounted: true, writable: true, status: 'ready', freeBytes: 100, totalBytes: 200, reason: null,
    };
    const ro: StorageDestination = { ...ready, writable: false, status: 'readonly', reason: 'Mounted read-only' };
    const off: StorageDestination = { ...ready, mounted: false, writable: false, status: 'unmounted', reason: 'Mount path is not available' };
    expect(destinationBlockReason(ready)).toBeNull();
    expect(destinationBlockReason(ro)).toMatch(/read-only/i);
    expect(destinationBlockReason(off)).toMatch(/not available|not mounted/i);
  });

  it('deduplicates and caps recent destinations', () => {
    let list = pushRecentDestination([], { rootId: 'default', rootLabel: 'Storage', dir: 'A' }, 1, 2);
    list = pushRecentDestination(list, { rootId: 'dock-1', rootLabel: 'Dock', dir: 'B' }, 2, 2);
    list = pushRecentDestination(list, { rootId: 'default', rootLabel: 'Storage', dir: '/A/' }, 3, 2);
    expect(list).toEqual([
      { rootId: 'default', rootLabel: 'Storage', dir: 'A', usedAt: 3 },
      { rootId: 'dock-1', rootLabel: 'Dock', dir: 'B', usedAt: 2 },
    ]);
  });
});

describe('server destination allowlist & resolution', () => {
  it('exposes primary, configured RW/RO, dock mounts, and unmounted targets with free space; hides escaping dock symlinks', async () => {
    const res = await get(destRoute);
    expect(res.status).toBe(200);
    const data = (await res.json()) as { destinations: StorageDestination[]; defaultId: string };
    expect(data.defaultId).toBe('default');
    const ids = data.destinations.map((d) => d.id);
    expect(ids).toContain('default');
    expect(ids).toContain('root-scratch-rw');
    expect(ids).toContain('root-archive');
    expect(ids).toContain('root-bay2');
    expect(ids).toContain('dock-usb-bay-1');
    // Symlink pointing outside STORAGE_DOCK_DIR must never appear.
    expect(ids.some((id) => id.includes('escape'))).toBe(false);

    const rw = data.destinations.find((d) => d.id === 'root-scratch-rw')!;
    expect(rw.mounted).toBe(true);
    expect(rw.writable).toBe(true);
    expect(rw.status).toBe('ready');
    expect(typeof rw.freeBytes).toBe('number');
    expect(typeof rw.totalBytes).toBe('number');

    const ro = data.destinations.find((d) => d.id === 'root-archive')!;
    expect(ro.mounted).toBe(true);
    expect(ro.writable).toBe(false);
    expect(ro.status).toBe('readonly');

    const unmounted = data.destinations.find((d) => d.id === 'root-bay2')!;
    expect(unmounted.mounted).toBe(false);
    expect(unmounted.writable).toBe(false);
    expect(unmounted.status).toBe('unmounted');
    expect(unmounted.freeBytes).toBeNull();
  });

  it('rejects unknown root IDs and raw filesystem paths', () => {
    expect(() => resolveDest('nonexistent')).toThrow(/Unknown storage destination/);
    expect(() => resolveDest(outsideDir)).toThrow(/Unknown storage destination/);
    expect(() => resolveDest('../outside')).toThrow(/Unknown storage destination/);
    expect(listDests().length).toBeGreaterThanOrEqual(5);
  });

  it('rejects writes to read-only and unmounted destinations through API handlers', async () => {
    // Read-only :ro configured root
    expect((await post(opRoute, { op: 'mkdir', root: 'root-archive', path: '', name: 'nope' })).status).toBe(403);
    expect((await post(bulkRoute, { op: 'delete', root: 'root-archive', paths: ['snapshot.txt'] })).status).toBe(403);
    expect((await post(upInit, { root: 'root-archive', dir: '', name: 'blocked.txt', size: 3 })).status).toBe(403);
    // Read works on :ro destination
    expect((await get(listRoute, { root: 'root-archive', path: '' })).status).toBe(200);
    expect((await get(rawRoute, { root: 'root-archive', path: 'snapshot.txt' })).status).toBe(200);

    // Unmounted destination rejects both reads and writes with 409
    expect((await get(listRoute, { root: 'root-bay2', path: '' })).status).toBe(409);
    expect((await post(opRoute, { op: 'mkdir', root: 'root-bay2', path: '', name: 'nope' })).status).toBe(409);
    expect((await post(upInit, { root: 'root-bay2', dir: '', name: 'blocked.txt', size: 3 })).status).toBe(409);

    // Filesystem permission read-only root (when not running as root)
    if (process.getuid && process.getuid() !== 0) {
      const perm = listDests().find((d) => d.id === 'root-permro')!;
      expect(perm.writable).toBe(false);
      expect(perm.status).toBe('readonly');
      expect((await post(upInit, { root: 'root-permro', dir: '', name: 'blocked.txt', size: 3 })).status).toBe(403);
    }
  });

  it('uploads into a writable dock target and blocks if unmounted before complete()', async () => {
    const tempBay = path.join(dockDir, 'USB-Temp');
    fs.mkdirSync(tempBay, { recursive: true });

    // Happy path into USB-Bay-1
    const initRes = await post(upInit, { root: 'dock-usb-bay-1', dir: '', name: 'dock-file.txt', size: 5 });
    expect(initRes.status).toBe(201);
    const { id } = (await initRes.json()) as { id: string };
    expect((await upPut(new Request('http://lab.local/api/x?offset=0', { method: 'PUT', body: 'hello' }), ctx({ id }))).status).toBe(200);
    expect((await post(upDone, { overwrite: false }, { id })).status).toBe(200);
    expect(fs.readFileSync(path.join(dockBay, 'dock-file.txt'), 'utf8')).toBe('hello');

    // Mid-upload unmount fails cleanly at complete()
    const init2 = await post(upInit, { root: 'dock-usb-temp', dir: '', name: 'lost.txt', size: 4 });
    expect(init2.status).toBe(201);
    const id2 = ((await init2.json()) as { id: string }).id;
    expect((await upPut(new Request('http://lab.local/api/x?offset=0', { method: 'PUT', body: 'data' }), ctx({ id: id2 }))).status).toBe(200);
    fs.rmSync(tempBay, { recursive: true, force: true });
    const done2 = await post(upDone, { overwrite: false }, { id: id2 });
    expect([400, 409]).toContain(done2.status);
  });

  it('enforces fs.realpath jail containment within each configured root (blocks outside, cross-root, dangling, and traversal)', async () => {
    for (const hostile of ['../outside/secret.txt', 'escape-link.txt', 'cross-root.txt', 'dangle.txt']) {
      const r = await get(rawRoute, { root: 'root-scratch-rw', path: hostile });
      expect([400, 404], `raw ${hostile}`).toContain(r.status);
      expect(await r.text()).not.toContain('OUTSIDE-SECRET');
    }

    const listRes = await get(listRoute, { root: 'root-scratch-rw', path: '' });
    expect(listRes.status).toBe(200);
    const names = ((await listRes.json()) as { entries: { name: string }[] }).entries.map((e) => e.name);
    expect(names).toContain('hello.txt');
    expect(names).not.toContain('escape-link.txt');
    expect(names).not.toContain('cross-root.txt');
    expect(names).not.toContain('dangle.txt');

    expect((await post(upInit, { root: 'root-scratch-rw', dir: '../outside', name: 'pwn.txt', size: 1 })).status).toBe(400);
    expect((await post(opRoute, { op: 'mkdir', root: 'root-scratch-rw', path: '../outside', name: 'pwn' })).status).toBe(400);
    expect(fs.existsSync(path.join(outsideDir, 'pwn.txt'))).toBe(false);
    expect(fs.existsSync(path.join(outsideDir, 'pwn'))).toBe(false);
  });
});
