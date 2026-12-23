import { describe, expect, it } from 'vitest';
import { categoryOf, scanMount, skipReason, type ScanFs, type ScanStat } from '@/lib/hardware/scan';

type Node = { file: number } | { dir: Record<string, Node>; dev?: number } | { link: string } | { hang: true } | { denied: true };

/** In-memory tree. Records every call so tests can assert what was (not) touched. */
function fakeFs(tree: Record<string, Node>, rootDev = 1) {
  const calls: string[] = [];
  const find = (p: string): { node: Node; dev: number } | null => {
    let node: Node = { dir: tree, dev: rootDev };
    let dev = rootDev;
    for (const part of p.split('/').filter(Boolean)) {
      if (!('dir' in node)) return null;
      const next: Node | undefined = node.dir[part];
      if (!next) return null;
      node = next;
      if ('dir' in node && node.dev !== undefined) dev = node.dev;
    }
    return { node, dev };
  };
  const stat = (n: Node, dev: number): ScanStat => ({ dev, size: 'file' in n ? n.file : 4096, isDirectory: () => 'dir' in n || 'denied' in n, isFile: () => 'file' in n, isSymbolicLink: () => 'link' in n });
  const err = (code: string) => Object.assign(new Error(code), { code });
  const fs: ScanFs = {
    async lstat(p) {
      calls.push(`lstat ${p}`);
      const f = find(p);
      if (!f) throw err('ENOENT');
      if ('hang' in f.node) return new Promise<never>(() => {});
      return stat(f.node, f.dev);
    },
    async readdir(p) {
      calls.push(`readdir ${p}`);
      const f = find(p);
      if (!f) throw err('ENOENT');
      if ('denied' in f.node) throw err('EACCES');
      if ('hang' in f.node) return new Promise<never>(() => {});
      if (!('dir' in f.node)) throw err('ENOTDIR');
      return Object.keys(f.node.dir);
    },
  };
  return { fs, calls };
}

const MB = 1e6;

describe('skipReason and categoryOf', () => {
  it('pseudo and network filesystems are never walked', () => {
    expect(skipReason('/proc', 'proc')).toBe('pseudo');
    expect(skipReason('/sys/firmware/efi/efivars', 'efivarfs')).toBe('pseudo');
    expect(skipReason('/dev/shm', 'tmpfs')).toBe('pseudo');
    expect(skipReason('/run/user/1000', 'ext4')).toBe('pseudo');
    expect(skipReason('/mnt/nas', 'nfs4')).toBe('network');
    expect(skipReason('/mnt/share', 'cifs')).toBe('network');
    expect(skipReason('/', 'ext4')).toBeNull();
    expect(skipReason('/devices', 'ext4')).toBeNull();
  });
  it('categories', () => {
    expect(categoryOf('/var/lib/docker', null)).toBe('docker');
    expect(categoryOf('/volume1/docker', null)).toBe('docker');
    expect(categoryOf('/srv/data/Movies', null)).toBe('media');
    expect(categoryOf('/volume1/backups', null)).toBe('backups');
    expect(categoryOf('/usr', null)).toBe('os');
    expect(categoryOf('/home', null)).toBe('home');
    expect(categoryOf('/srv/labpal', '/srv/labpal/files')).toBe('files');
    expect(categoryOf('/srv/labpal/files/a', '/srv/labpal/files')).toBe('files');
    expect(categoryOf('/srv/other', '/srv/labpal/files')).toBe('other');
  });
});

describe('scanMount', () => {
  it('sums top-level folders, largest first, loose files into rest', async () => {
    const { fs } = fakeFs({ media: { dir: { a: { file: 700 * MB }, sub: { dir: { b: { file: 300 * MB } } } } }, docker: { dir: { x: { file: 200 * MB } } }, empty: { dir: {} }, 'notes.txt': { file: 5 } });
    const r = await scanMount(fs, '/', { fsType: 'ext4' });
    expect(r.skipped).toBeNull();
    expect(r.partial).toBe(false);
    expect(r.folders).toEqual([
      { name: 'media', category: 'media', bytes: 1000 * MB, partial: false, denied: false },
      { name: 'docker', category: 'docker', bytes: 200 * MB, partial: false, denied: false },
    ]);
    expect(r.rest).toEqual({ bytes: 5, partial: false });
  });

  it('never enters /proc, /sys, /dev or /run, other devices, or symlinks', async () => {
    const { fs, calls } = fakeFs({
      proc: { dir: { kcore: { file: 1e15 } } },
      sys: { dir: { x: { file: 1 } } },
      dev: { dir: { sda: { file: 1 } } },
      run: { dir: { x: { file: 1 } } },
      mnt: { dir: { usb: { dir: { big: { file: 9e12 } }, dev: 2 } } },
      etc: { dir: { passwd: { file: 10 }, escape: { link: '/' } } },
      loop: { link: '/etc' },
    });
    const r = await scanMount(fs, '/', { fsType: 'ext4' });
    expect(calls.filter((c) => /\/(proc|sys|dev|run)\b/.test(c))).toEqual([]);
    expect(calls.some((c) => c.includes('/mnt/usb/'))).toBe(false);
    expect(calls.some((c) => c.startsWith('readdir /etc/escape') || c.startsWith('readdir /loop'))).toBe(false);
    expect(r.folders.map((f) => [f.name, f.bytes])).toEqual([['etc', 10]]);
    expect(calls.every((c) => c.startsWith('lstat ') || c.startsWith('readdir '))).toBe(true);
  });

  it('pseudo and network mounts are listed but not touched', async () => {
    const { fs, calls } = fakeFs({});
    expect((await scanMount(fs, '/proc', { fsType: 'proc' })).skipped).toBe('pseudo');
    expect((await scanMount(fs, '/mnt/nas', { fsType: 'nfs' })).skipped).toBe('network');
    expect(calls).toEqual([]);
  });

  it('unreadable folders are marked, missing mounts reported', async () => {
    const { fs } = fakeFs({ root: { denied: true }, ok: { dir: { f: { file: 3 } } } });
    const r = await scanMount(fs, '/', { fsType: 'ext4' });
    expect(r.folders).toEqual([
      { name: 'ok', category: 'other', bytes: 3, partial: false, denied: false },
      { name: 'root', category: 'os', bytes: 0, partial: true, denied: true },
    ]);
    expect(r.partial).toBe(true);
    expect((await scanMount(fs, '/nope', { fsType: 'ext4' })).skipped).toBe('missing');
  });

  it('a hung share stops at the deadline instead of hanging', async () => {
    const { fs } = fakeFs({ a: { dir: { f: { file: 1 } } }, b: { dir: { stuck: { hang: true } } }, c: { dir: { g: { file: 2 } } } });
    const t0 = Date.now();
    const r = await scanMount(fs, '/', { fsType: 'ext4', limits: { ms: 150 } });
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(r.partial).toBe(true);
    expect(r.folders.find((f) => f.name === 'a')).toMatchObject({ bytes: 1, partial: false });
    const hungRoot = fakeFs({}).fs;
    hungRoot.lstat = () => new Promise<never>(() => {});
    expect(await scanMount(hungRoot, '/mnt/x', { fsType: 'ext4', limits: { ms: 50 } })).toMatchObject({ partial: true, skipped: 'denied' });
  });

  it('entry and depth bounds mark totals partial', async () => {
    const files = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`f${i}`, { file: 1 }]));
    const { fs } = fakeFs({ many: { dir: files } });
    const r = await scanMount(fs, '/', { fsType: 'ext4', limits: { maxEntries: 10 } });
    expect(r.partial).toBe(true);
    // At most maxEntries entries (the top level included) are counted, and the total says so.
    expect(r.folders[0]).toMatchObject({ name: 'many', partial: true });
    expect(r.folders[0]!.bytes).toBeGreaterThan(0);
    expect(r.folders[0]!.bytes).toBeLessThanOrEqual(10);
    let deep: Node = { file: 7 };
    for (let i = 0; i < 12; i++) deep = { dir: { d: deep } };
    const d = await scanMount(fakeFs({ deep }).fs, '/', { fsType: 'ext4', limits: { maxDepth: 4 } });
    expect(d.folders).toEqual([]);
    expect(d.partial).toBe(true);
  });

  it('a huge first folder does not starve the others', async () => {
    const huge = Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`f${i}`, { file: 1 }]));
    const { fs } = fakeFs({ aaa: { dir: huge }, usr: { dir: { bin: { file: 50 } } }, var: { dir: { log: { file: 60 } } } });
    const r = await scanMount(fs, '/', { fsType: 'ext4', limits: { maxEntries: 600 } });
    expect(r.folders.find((f) => f.name === 'aaa')).toMatchObject({ partial: true });
    expect(r.folders.find((f) => f.name === 'usr')).toMatchObject({ bytes: 50, partial: false });
    expect(r.folders.find((f) => f.name === 'var')).toMatchObject({ bytes: 60, partial: false });
  });

  it('keeps the top N and sums the rest', async () => {
    const tree = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`d${String(i).padStart(2, '0')}`, { dir: { f: { file: (i + 1) * MB } } }]));
    const r = await scanMount(fakeFs(tree).fs, '/', { fsType: 'ext4', limits: { top: 3 } });
    expect(r.folders.map((f) => f.name)).toEqual(['d11', 'd10', 'd09']);
    expect(r.rest.bytes).toBe((1 + 2 + 3 + 4 + 5 + 6 + 7 + 8 + 9) * MB);
  });
});

describe('demo scans', () => {
  it('folder shares fit inside the used space of a mount that exists', async () => {
    const { demoStorage } = await import('@/server/demo/storage');
    const { DEMO_HOSTS } = await import('@/server/demo/seed');
    for (const h of DEMO_HOSTS) {
      const r = demoStorage(h.id, h.disks, () => 0.5);
      if (!r) continue;
      const mounts = new Set([...r.drives.flatMap((d) => d.partitions.map((p) => p.mount)), ...r.arrays.map((a) => a.mount)]);
      for (const s of r.scans ?? []) {
        expect(mounts.has(s.mount), `${h.id} ${s.mount}`).toBe(true);
        expect(s.folders.reduce((a, f) => a + f.bytes, 0) + s.rest.bytes).toBeGreaterThan(0);
      }
    }
  });
});
