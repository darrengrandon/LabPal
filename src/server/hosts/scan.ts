import 'server-only';
import { shared } from '@/server/global';
import { lstat, readdir, realpath } from 'node:fs/promises';
import { scanMount, type MountScan, type ScanFs } from '@/lib/hardware/scan';

const TTL = 30 * 60_000;
const slot = shared('scans', (): { last?: { at: number; key: string; scans: MountScan[] }; scanning: boolean } => ({ scanning: false }));

/** Read-only: the scanner only ever calls these two. */
const nodeFs: ScanFs = { lstat: (p) => lstat(p), readdir: (p) => readdir(p) };

export type ScanTarget = { mount: string; fsType: string | null };

/**
 * Latest folder scans for these mounts. Never waits for a scan: when the cached result is stale
 * (or the mounts changed) one background pass starts, scanning mounts one at a time, each bounded
 * by `SCAN_LIMITS`.
 */
export function latestScans(targets: ScanTarget[], storageRoot: string | null, now = Date.now()): MountScan[] {
  const key = targets.map((t) => t.mount).join('\n');
  const c = slot.last;
  if ((!c || c.key !== key || now - c.at > TTL) && !slot.scanning) {
    slot.scanning = true;
    void (async () => {
      const root = storageRoot ? await realpath(storageRoot).catch(() => storageRoot) : null;
      const scans: MountScan[] = [];
      for (const t of targets.slice(0, 8)) scans.push(await scanMount(nodeFs, t.mount, { fsType: t.fsType, storageRoot: root }));
      slot.last = { at: Date.now(), key, scans };
    })()
      .catch(() => undefined)
      .finally(() => {
        slot.scanning = false;
      });
  }
  return c && c.key === key ? c.scans : [];
}
