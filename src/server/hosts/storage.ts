import 'server-only';
import { bounded } from '@/lib/timeout';
import { readFile } from 'node:fs/promises';
import * as si from 'systeminformation';
import { joinStorage, parseMdstat, withHealth, type StorageReport } from '@/lib/hardware/storage';
import { readSmart } from './smart';
import { env } from '../env';
import { latestScans } from './scan';

const TTL = 5 * 60_000;
const g = globalThis as unknown as { __labpalStorage?: { at: number; report: StorageReport }; __labpalStorageRefresh?: Promise<StorageReport> };

const clip = <T,>(xs: T[], n: number) => xs.slice(0, n);

async function collect(): Promise<StorageReport> {
  const [layout, blocks, fs, mdstat] = await Promise.all([
    // diskLayout may run smartctl per drive itself, so it gets longer.
    bounded(si.diskLayout(), 20_000, []),
    bounded(si.blockDevices(), 5000, []),
    bounded(si.fsSize(), 5000, []),
    bounded(readFile('/proc/mdstat', 'utf8'), 2000, ''),
  ]);
  const joined = joinStorage({ layout, blocks, fs, md: parseMdstat(mdstat) });
  // One drive at a time: smartctl on many disks at once can stall a small host.
  const drives = [];
  // smartctl has its own 8 s kill timer; this also covers a process stuck in the kernel.
  for (const d of joined.drives.slice(0, 64)) drives.push(withHealth(d, await bounded(readSmart(d.device), 10_000, { available: false, reason: 'error' })));
  const r = { ...joined, drives };
  // Keep within the ingest schema's bounds.
  const s = (v: string | null, n: number) => (v === null ? null : v.slice(0, n));
  return {
    ...r,
    drives: clip(r.drives, 64).map((d) => ({ ...d, model: d.model.slice(0, 120), brand: s(d.brand, 64), serial: s(d.serial, 64), partitions: clip(d.partitions, 128).map((p) => ({ ...p, label: s(p.label, 64), fsType: s(p.fsType, 32) })) })),
    arrays: clip(r.arrays, 32),
  };
}

/**
 * Drive layout changes rarely and `diskLayout()` is slow (it may run smartctl per drive), so the
 * report is cached for five minutes. A stale report is returned while one refresh runs.
 */
export async function readStorage(now = Date.now()): Promise<StorageReport> {
  const report = await layout(now);
  const e = env();
  // The File hub lives on the server, so an agent has no files root to point at.
  const filesRoot = e.agent ? null : e.storageRoot;
  const fsTypes = new Map(report.drives.flatMap((d) => d.partitions.map((p) => [p.mount, p.fsType] as const)));
  const mounts = [...new Set([...report.drives.flatMap((d) => d.partitions.map((p) => p.mount)), ...report.arrays.map((a) => a.mount)].filter((m): m is string => !!m))];
  const scans = latestScans(mounts.map((m) => ({ mount: m, fsType: fsTypes.get(m) ?? null })), filesRoot, now);
  return { ...report, scans, filesRoot };
}

async function layout(now: number): Promise<StorageReport> {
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
