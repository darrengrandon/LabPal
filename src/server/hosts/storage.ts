import { readFile } from 'node:fs/promises';
import * as si from 'systeminformation';
import { joinStorage, parseMdstat, type StorageReport } from '@/lib/hardware/storage';

const TTL = 5 * 60_000;
const g = globalThis as unknown as { __labpalStorage?: { at: number; report: StorageReport }; __labpalStorageRefresh?: Promise<StorageReport> };

const clip = <T,>(xs: T[], n: number) => xs.slice(0, n);

async function collect(): Promise<StorageReport> {
  const [layout, blocks, fs, mdstat] = await Promise.all([
    si.diskLayout().catch(() => []),
    si.blockDevices().catch(() => []),
    si.fsSize().catch(() => []),
    readFile('/proc/mdstat', 'utf8').catch(() => ''),
  ]);
  const r = joinStorage({ layout, blocks, fs, md: parseMdstat(mdstat) });
  // Keep within the ingest schema's bounds.
  const s = (v: string | null, n: number) => (v === null ? null : v.slice(0, n));
  return {
    drives: clip(r.drives, 64).map((d) => ({ ...d, model: d.model.slice(0, 120), brand: s(d.brand, 64), serial: s(d.serial, 64), partitions: clip(d.partitions, 128).map((p) => ({ ...p, label: s(p.label, 64), fsType: s(p.fsType, 32) })) })),
    arrays: clip(r.arrays, 32),
  };
}

/**
 * Drive layout changes rarely and `diskLayout()` is slow (it may run smartctl per drive), so the
 * report is cached for five minutes. A stale report is returned while one refresh runs.
 */
export async function readStorage(now = Date.now()): Promise<StorageReport> {
  const c = g.__labpalStorage;
  if (c && now - c.at < TTL) return c.report;
  g.__labpalStorageRefresh ??= collect()
    .then((report) => {
      g.__labpalStorage = { at: Date.now(), report };
      return report;
    })
    .finally(() => {
      g.__labpalStorageRefresh = undefined;
    });
  return c ? c.report : g.__labpalStorageRefresh;
}
