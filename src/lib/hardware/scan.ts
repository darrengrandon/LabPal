/**
 * Read-only "what fills this disk" scan: the largest top-level folders of a mount with their
 * sizes. Pure apart from the injected fs, so the bounds are tested with a fake one:
 * - only `lstat` and `readdir`; nothing is opened, written or followed (symlinks are skipped);
 * - one filesystem: a directory on another device (a nested mount) is not entered;
 * - never /proc, /sys, /dev, /run, and pseudo or network filesystems are not scanned at all;
 * - bounded depth, entry count and wall time; every fs call races the deadline, so a hung
 *   network share cannot stall the caller. Totals that hit a bound are marked partial.
 */

import { posix } from 'node:path';

export type FolderCategory = 'docker' | 'media' | 'backups' | 'os' | 'files' | 'home' | 'other';

export type FolderUsage = { name: string; category: FolderCategory; bytes: number; partial: boolean; denied: boolean };

export type MountScan = {
  mount: string;
  at: number;
  /** Largest top-level folders first. */
  folders: FolderUsage[];
  /** Loose files at the top level plus the folders not listed. */
  rest: { bytes: number; partial: boolean };
  partial: boolean;
  skipped: 'pseudo' | 'network' | 'denied' | 'missing' | null;
};

export type ScanStat = { dev: number; size: number; isDirectory(): boolean; isFile(): boolean; isSymbolicLink(): boolean };
export type ScanFs = { lstat(p: string): Promise<ScanStat>; readdir(p: string): Promise<string[]> };

export type ScanLimits = { maxDepth: number; maxEntries: number; ms: number; top: number };
export const SCAN_LIMITS: ScanLimits = { maxDepth: 8, maxEntries: 200_000, ms: 8000, top: 8 };

/** Kernel and virtual filesystems: nothing on them is stored data. */
export const PSEUDO_FS = /^(proc|sysfs|devtmpfs|devpts|tmpfs|ramfs|cgroup2?|securityfs|debugfs|tracefs|configfs|pstore|bpf|mqueue|hugetlbfs|fusectl|binfmt_misc|autofs|efivarfs|nsfs|rpc_pipefs|overlay|squashfs|swap)$/i;
/** Network shares can hang on a dead server; they are listed but not walked. */
export const NETWORK_FS = /^(nfs4?|cifs|smb3?|smbfs|sshfs|fuse\.sshfs|fuse\.rclone|9p|afs|ceph|glusterfs|fuse\.glusterfs|davfs|fuse\.davfs2?)$/i;
/** Never entered, whatever filesystem they sit on. */
export const NEVER = ['/proc', '/sys', '/dev', '/run'];

const under = (p: string, root: string) => p === root || p.startsWith(root.endsWith('/') ? root : `${root}/`);

export function skipReason(mount: string, fsType: string | null): MountScan['skipped'] {
  if (fsType && NETWORK_FS.test(fsType)) return 'network';
  if ((fsType && PSEUDO_FS.test(fsType)) || NEVER.some((n) => under(mount, n))) return 'pseudo';
  return null;
}

const MEDIA = /^(media|movies?|films?|tv|shows|series|music|audio|photos?|pictures|video|videos|plex|jellyfin|emby)$/i;
const BACKUP = /^(backups?|bak|time ?machine|timemachine|borg|restic|snapshots?|@snapshots|\.snapshots|archive)$/i;
const OS = new Set(['/usr', '/var', '/boot', '/etc', '/opt', '/lib', '/lib64', '/lib32', '/bin', '/sbin', '/snap', '/srv/os', '/root', '/tmp', '/var/cache', '/var/log']);

export function categoryOf(path: string, storageRoot: string | null): FolderCategory {
  if (storageRoot && (under(path, storageRoot) || under(storageRoot, path))) return 'files';
  if (/\/(docker|containerd|containers)(\/|$)/.test(path) || under(path, '/var/lib/docker')) return 'docker';
  const name = posix.basename(path);
  if (MEDIA.test(name)) return 'media';
  if (BACKUP.test(name)) return 'backups';
  if (under(path, '/home') || path === '/home') return 'home';
  if (OS.has(path)) return 'os';
  return 'other';
}

class Deadline extends Error {}

export async function scanMount(fs: ScanFs, mount: string, opts: { fsType?: string | null; storageRoot?: string | null; now?: () => number; limits?: Partial<ScanLimits> } = {}): Promise<MountScan> {
  const now = opts.now ?? Date.now;
  const lim = { ...SCAN_LIMITS, ...opts.limits };
  const start = now();
  const end = start + lim.ms;
  const base: MountScan = { mount, at: start, folders: [], rest: { bytes: 0, partial: false }, partial: false, skipped: skipReason(mount, opts.fsType ?? null) };
  if (base.skipped) return base;

  /** A share of the time and entry budget; one per top-level folder, so no folder starves the rest. */
  type Budget = { end: number; entries: number; out: boolean };
  const race = <T,>(p: Promise<T>, b: Budget): Promise<T> => {
    const left = Math.min(b.end, end) - now();
    if (left <= 0) {
      b.out = true;
      return Promise.reject(new Deadline());
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    return Promise.race([
      p,
      new Promise<never>((_, rej) => {
        timer = setTimeout(() => {
          b.out = true;
          rej(new Deadline());
        }, left);
      }),
    ]).finally(() => clearTimeout(timer));
  };
  const whole: Budget = { end, entries: lim.maxEntries, out: false };

  let rootStat: ScanStat;
  let names: string[];
  try {
    rootStat = await race(fs.lstat(mount), whole);
    if (!rootStat.isDirectory()) return { ...base, skipped: 'missing' };
    names = await race(fs.readdir(mount), whole);
  } catch (e) {
    if (e instanceof Deadline) return { ...base, partial: true, skipped: 'denied' };
    const code = (e as NodeJS.ErrnoException).code;
    return { ...base, skipped: code === 'ENOENT' || code === 'ENOTDIR' ? 'missing' : 'denied' };
  }

  type Total = { bytes: number; partial: boolean; denied: boolean };
  const skip = (p: string) => NEVER.some((n) => under(p, n));
  const BATCH = 64;

  /** lstat a batch of paths in parallel; a failure leaves a null and marks the total partial. */
  async function statAll(paths: string[], t: Total, b: Budget): Promise<(ScanStat | null)[]> {
    return Promise.all(
      paths.map((p) =>
        race(fs.lstat(p), b).catch(() => {
          t.partial = true;
          return null;
        }),
      ),
    );
  }

  async function walk(path: string, depth: number, t: Total, b: Budget): Promise<void> {
    if (depth >= lim.maxDepth) return void (t.partial = true);
    let kids: string[];
    try {
      kids = await race(fs.readdir(path), b);
    } catch (e) {
      if (!(e instanceof Deadline)) t.denied = true;
      t.partial = true;
      return;
    }
    const paths = kids.map((k) => posix.join(path, k)).filter((p) => !skip(p));
    for (let i = 0; i < paths.length; i += BATCH) {
      const chunk = paths.slice(i, i + BATCH).slice(0, Math.max(0, b.entries));
      b.entries -= chunk.length;
      if (b.out || chunk.length < Math.min(BATCH, paths.length - i)) {
        b.out = true;
        t.partial = true;
      }
      const stats = await statAll(chunk, t, b);
      for (let k = 0; k < chunk.length; k++) {
        const st = stats[k];
        if (!st || st.isSymbolicLink()) continue;
        if (st.isFile()) t.bytes += st.size;
        else if (st.isDirectory() && st.dev === rootStat.dev && !b.out) await walk(chunk[k]!, depth + 1, t, b);
        else if (st.isDirectory() && st.dev === rootStat.dev) t.partial = true;
      }
      if (b.out) return;
    }
  }

  const loose: Total = { bytes: 0, partial: false, denied: false };
  const top = names.sort().map((n) => posix.join(mount, n)).filter((p) => !skip(p));
  const stats = await statAll(top, loose, whole);
  const dirs = top.flatMap((p, i) => {
    const st = stats[i];
    if (!st || st.isSymbolicLink()) return [];
    if (st.isFile()) loose.bytes += st.size;
    return st.isDirectory() && st.dev === rootStat.dev ? [p] : [];
  });

  const folders: FolderUsage[] = [];
  let entriesLeft = lim.maxEntries - top.length;
  for (let i = 0; i < dirs.length; i++) {
    const path = dirs[i]!;
    const share = dirs.length - i;
    const b: Budget = { end: now() + Math.max(0, end - now()) / share, entries: Math.floor(Math.max(0, entriesLeft) / share), out: false };
    const before = b.entries;
    const t: Total = { bytes: 0, partial: false, denied: false };
    await walk(path, 1, t, b);
    entriesLeft -= before - Math.max(0, b.entries);
    folders.push({ name: posix.basename(path), category: categoryOf(path, opts.storageRoot ?? null), ...t });
  }
  const stopped = now() >= end || whole.out;

  folders.sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
  const shown = folders.slice(0, lim.top).filter((f) => f.bytes > 0 || f.denied);
  const rest = [...folders.slice(lim.top), ...folders.slice(0, lim.top).filter((f) => !shown.includes(f))];
  const other = rest.reduce((a, f) => ({ bytes: a.bytes + f.bytes, partial: a.partial || f.partial }), { bytes: loose.bytes, partial: loose.partial });
  return { ...base, folders: shown, rest: other, partial: stopped || folders.some((f) => f.partial) || loose.partial };
}
