import 'server-only';
import { lstat, readdir, realpath } from 'node:fs/promises';
import { scanMount, type MountScan, type ScanFs } from '@/lib/hardware/scan';

const TTL = 30 * 60_000;
const g = globalThis as unknown as { __labpalScans?: { at: number; key: string; scans: MountScan[] }; __labpalScanning?: boolean };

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
  const c = g.__labpalScans;
  if ((!c || c.key !== key || now - c.at > TTL) && !g.__labpalScanning) {
    g.__labpalScanning = true;
    void (async () => {
      const root = storageRoot ? await realpath(storageRoot).catch(() => storageRoot) : null;
      const scans: MountScan[] = [];
      for (const t of targets.slice(0, 8)) scans.push(await scanMount(nodeFs, t.mount, { fsType: t.fsType, storageRoot: root }));
      g.__labpalScans = { at: Date.now(), key, scans };
    })()
      .catch(() => undefined)
      .finally(() => {
        g.__labpalScanning = false;
      });
  }
  return c && c.key === key ? c.scans : [];
}
