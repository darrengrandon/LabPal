/**
 * Physical storage: drives joined to partitions, labels, mounts, RAID arrays and usage. Pure: the
 * inputs mirror systeminformation's `diskLayout()`, `blockDevices()`, `fsSize()` and the text of
 * `/proc/mdstat`, so the join is tested without hardware.
 */

import type { MountScan } from './scan';
import type { SmartInfo } from './smart';

export type DriveKind = 'nvme' | 'ssd' | 'hdd' | 'sd' | 'emmc' | 'usb' | 'other';

export type StoragePartition = {
  name: string;
  label: string | null;
  fsType: string | null;
  mount: string | null;
  size: number;
  used: number | null;
  available: number | null;
  /** md array this partition belongs to, e.g. "md2". */
  raid: string | null;
};

export type StorageDrive = {
  name: string;
  device: string;
  kind: DriveKind;
  interface: string;
  model: string;
  brand: string | null;
  serial: string | null;
  size: number;
  removable: boolean;
  temp: number | null;
  smart: 'ok' | 'failing' | 'unknown';
  /** smartctl readings, or why there are none. Absent until read. */
  health?: SmartInfo;
  /** md array the whole disk belongs to (no partition table). */
  raid: string | null;
  partitions: StoragePartition[];
};

export type RaidArray = { name: string; level: string; members: string[]; size: number; mount: string | null; used: number | null; available: number | null; degraded: boolean };

export type StorageReport = {
  drives: StorageDrive[];
  arrays: RaidArray[];
  /** What fills each mount (largest top-level folders). Arrives after the first background scan. */
  scans?: MountScan[];
  /** The File hub's root on this host, when this host is the LabPal server. */
  filesRoot?: string | null;
};

// Inputs: the systeminformation fields used here.
export type LayoutIn = { device: string; type: string; name: string; vendor: string; size: number; serialNum: string; interfaceType: string; smartStatus: string; temperature: number | null };
export type BlockIn = { name: string; type: string; fsType: string; mount: string; size: number; physical: string; label: string; model: string; serial: string; removable: boolean; protocol: string; device: string };
export type FsIn = { fs: string; type: string; mount: string; size: number; used: number; available: number };
export type MdArray = { name: string; level: string; members: string[]; degraded: boolean };

/** Devices that are not physical drives. */
const VIRTUAL = /^(loop|zram|ram|sr|fd|nbd|dm-|md)\d*/;

/**
 * `/proc/mdstat`: "md2 : active raid5 sdd3[3] sdc3[2] sdb3[1] sda3[0]" then a status line
 * "… [4/4] [UUUU]"; an underscore in the [UU_U] map means a missing member.
 */
export function parseMdstat(text: string): MdArray[] {
  const out: MdArray[] = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = /^(md\d+)\s*:\s*(?:active|inactive)(?:\s+\([^)]*\))?\s+(?:(raid\d+|linear|raid10)\s+)?(.*)$/.exec(lines[i]!.trim());
    if (!m) continue;
    const members = [...m[3]!.matchAll(/([a-z0-9]+)\[\d+\](?:\([A-Z]\))?/g)].map((x) => x[1]!);
    const status = lines[i + 1] ?? '';
    const map = /\[([U_]+)\]/.exec(status);
    out.push({ name: m[1]!, level: m[2] ?? 'linear', members, degraded: !!map && map[1]!.includes('_') });
  }
  return out;
}

const BRANDS: [RegExp, string][] = [
  [/^samsung|^mz-?[0-9a-z]{4}/i, 'Samsung'],
  [/^(wdc|wd[ _-]|western digital|wd\d)/i, 'Western Digital'],
  [/^(st\d|seagate)/i, 'Seagate'],
  [/^(sk ?hynix|hfm|hfs)/i, 'SK hynix'],
  [/^(ct\d|crucial)/i, 'Crucial'],
  [/^micron/i, 'Micron'],
  [/^kingston|^sa400|^skc/i, 'Kingston'],
  [/^(intel|ssdpe|ssdsc)/i, 'Intel'],
  [/^(toshiba|kioxia|kxg|thnsn)/i, 'Kioxia / Toshiba'],
  [/^(hgst|hus|huh)/i, 'HGST'],
  [/^sandisk|^sd[a-z]{2}\d/i, 'SanDisk'],
  [/^lexar/i, 'Lexar'],
  [/^sabrent/i, 'Sabrent'],
  [/^corsair/i, 'Corsair'],
  [/^(teamgroup|t-force|team)/i, 'TeamGroup'],
  [/^(adata|xpg)/i, 'ADATA'],
];

export function brandOf(model: string, vendor = ''): string | null {
  const v = vendor.trim();
  if (v && !/^(ata|nvme|usb|generic|0x[0-9a-f]+)$/i.test(v)) return v;
  for (const [re, name] of BRANDS) if (re.test(model.trim())) return name;
  return null;
}

/** Model strings from udev use underscores for spaces ("SKHynix_HFM512GD3HX015N"). */
export const cleanModel = (s: string) => s.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();

export function driveKind(name: string, layout: LayoutIn | undefined, block: BlockIn | undefined, allNames: Set<string>): DriveKind {
  const iface = `${layout?.interfaceType ?? ''} ${block?.protocol ?? ''}`.toLowerCase();
  if (name.startsWith('nvme') || /nvme/i.test(layout?.type ?? '')) return 'nvme';
  if (name.startsWith('mmcblk')) return allNames.has(`${name}boot0`) ? 'emmc' : 'sd';
  if (/usb/.test(iface)) return 'usb';
  const type = `${layout?.type ?? ''} ${block?.physical ?? ''}`.toUpperCase();
  if (/\bHD(D)?\b/.test(type)) return 'hdd';
  if (/SSD/.test(type)) return 'ssd';
  return 'other';
}

const INTERFACE: Record<DriveKind, string> = { nvme: 'NVMe (PCIe)', ssd: 'SATA', hdd: 'SATA', sd: 'SD card', emmc: 'eMMC', usb: 'USB', other: 'Other' };

function smartOf(status: string | undefined): StorageDrive['smart'] {
  const s = (status ?? '').toLowerCase();
  if (s === 'ok' || s === 'passed') return 'ok';
  if (/fail|predict/.test(s)) return 'failing';
  return 'unknown';
}

/** Parent disk of a partition name: sda1 → sda, nvme0n1p2 → nvme0n1, mmcblk0p1 → mmcblk0. */
export function partOf(part: string): string | null {
  const m = /^(nvme\d+n\d+|mmcblk\d+|md\d+)p\d+$/.exec(part) ?? /^([a-z]+)\d+$/.exec(part);
  return m ? m[1]! : null;
}

const nz = (s: string | undefined | null) => (s && s.trim() ? s.trim() : null);

export function joinStorage({ layout, blocks, fs, md = [] }: { layout: LayoutIn[]; blocks: BlockIn[]; fs: FsIn[]; md?: MdArray[] }): StorageReport {
  const byName = new Map(blocks.map((b) => [b.name, b]));
  const names = new Set(blocks.map((b) => b.name));
  const fsBy = (dev: string, mount: string) => fs.find((f) => f.fs === `/dev/${dev}` || (!!mount && f.mount === mount));
  const raidOf = (name: string) => md.find((a) => a.members.includes(name))?.name ?? null;

  const diskNames = new Set<string>();
  for (const l of layout) diskNames.add(l.device.replace(/^\/dev\//, ''));
  for (const b of blocks) if (b.type === 'disk') diskNames.add(b.name);

  const drives: StorageDrive[] = [];
  for (const name of [...diskNames].sort()) {
    if (VIRTUAL.test(name) || /boot\d$|rpmb$/.test(name)) continue;
    const l = layout.find((x) => x.device === `/dev/${name}`);
    const b = byName.get(name);
    const size = l?.size || b?.size || 0;
    if (!size) continue;
    const kind = driveKind(name, l, b, names);
    const partitions: StoragePartition[] = blocks
      .filter((p) => p.type === 'part' && (p.device ? p.device === `/dev/${name}` : partOf(p.name) === name))
      .sort((a, c) => a.name.localeCompare(c.name, undefined, { numeric: true }))
      .map((p) => {
        const f = fsBy(p.name, p.mount);
        const mount = nz(p.mount) && p.mount !== '[SWAP]' ? p.mount : null;
        return { name: p.name, label: nz(p.label), fsType: nz(p.fsType), mount, size: p.size, used: f ? f.used : null, available: f ? f.available : null, raid: raidOf(p.name) };
      });
    const model = cleanModel(nz(l?.name) ?? nz(b?.model) ?? '');
    drives.push({
      name,
      device: `/dev/${name}`,
      kind,
      interface: INTERFACE[kind],
      model,
      brand: brandOf(model, l?.vendor ?? ''),
      serial: nz(l?.serialNum) ?? nz(b?.serial),
      size,
      removable: !!b?.removable,
      temp: typeof l?.temperature === 'number' && l.temperature > 0 ? l.temperature : null,
      smart: smartOf(l?.smartStatus),
      raid: raidOf(name),
      partitions,
    });
  }

  const arrays: RaidArray[] = md.map((a) => {
    const b = byName.get(a.name);
    const f = fsBy(a.name, b?.mount ?? '');
    return { name: a.name, level: a.level, members: a.members, size: b?.size ?? f?.size ?? 0, mount: nz(b?.mount) ?? f?.mount ?? null, used: f ? f.used : null, available: f ? f.available : null, degraded: a.degraded };
  });
  return { drives, arrays };
}

/** Used / available bytes on a drive: its mounted partitions, or its share of an array. */
export function driveUsage(d: StorageDrive): { used: number; available: number } | null {
  let used = 0;
  let available = 0;
  let any = false;
  for (const p of d.partitions)
    if (p.used !== null && p.available !== null) {
      used += p.used;
      available += p.available;
      any = true;
    }
  return any ? { used, available } : null;
}

/** Fold a smartctl reading into a drive: it decides the health state and fills a missing temperature. */
export function withHealth(d: StorageDrive, health: SmartInfo): StorageDrive {
  if (!health.available) return { ...d, health };
  return { ...d, health, smart: health.passed === true ? 'ok' : health.passed === false ? 'failing' : d.smart, temp: d.temp ?? health.temp };
}
