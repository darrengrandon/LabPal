import type { PartDef } from './registry';
import { raised, type AssemblyModel, type DriveForm } from './shapes';
import type { StorageDrive, StorageReport } from './storage';

/**
 * Put a host's reported drives into its assembly. Pure. A drive takes the first free slot of the
 * first form factor it fits (NVMe: M.2, then a 2.5″ U.2 bay; SATA SSD: 2.5″, then a 3.5″ bay
 * with an adapter; HDD: 3.5″, then 2.5″; SD: the card slot). Optional slots (a Pi NVMe base,
 * a server boot card) are used only when no built-in slot fits. Drives that fit nowhere (USB,
 * eMMC, more drives than bays) are still listed as parts, without a 3D shape.
 */

const FITS: Record<StorageDrive['kind'], DriveForm[]> = {
  nvme: ['m2', '25'],
  ssd: ['25', '35'],
  hdd: ['35', '25'],
  sd: ['sd'],
  emmc: [],
  usb: [],
  other: ['25', '35'],
};

export const drivePartId = (name: string) => `drive:${name}`;
export const isDrivePart = (id: string | null | undefined) => !!id && id.startsWith('drive:');

export type Fitted = { model: AssemblyModel; placed: Set<string> };

export function fitDrives(model: AssemblyModel, drives: StorageDrive[]): Fitted {
  const slots = model.slots ?? [];
  const optional = model.optional?.slots ?? [];
  const takenSlot = new Map<number, string>();
  const takenOptional = new Map<number, string>();
  const placed = new Set<string>();

  // Internal media first so a board's own card slot is never taken by something else.
  const order = [...drives].sort((a, b) => FITS[a.kind].length - FITS[b.kind].length || a.name.localeCompare(b.name, undefined, { numeric: true }));
  for (const d of order) {
    let done = false;
    for (const form of FITS[d.kind]) {
      const i = slots.findIndex((s, k) => s.form === form && !takenSlot.has(k));
      if (i >= 0) {
        takenSlot.set(i, d.name);
        done = true;
        break;
      }
    }
    if (!done)
      for (const form of FITS[d.kind]) {
        const i = optional.findIndex((s, k) => s.form === form && !takenOptional.has(k));
        if (i >= 0) {
          takenOptional.set(i, d.name);
          done = true;
          break;
        }
      }
    if (done) placed.add(d.name);
  }

  const lift = Math.max(0, ...[...takenOptional.keys()].map((k) => optional[k]!.lift ?? 0));
  const bySlotEntry = new Map(slots.map((s, k) => [s.entry, k]));
  const parts = model.parts.map((p, entry) => {
    const k = bySlotEntry.get(entry);
    if (k === undefined) return p;
    const name = takenSlot.get(k);
    return name ? { id: drivePartId(name), shapes: p.shapes } : { id: p.id, shapes: slots[k]!.blank };
  });
  const lifted = lift ? parts.map((p) => ({ ...p, shapes: p.shapes.map((s) => raised(s, lift)) })) : parts;

  const carriers = new Set([...takenOptional.keys()].map((k) => optional[k]!.carrier));
  for (const c of carriers) lifted.push({ id: null, shapes: model.optional!.carriers[c] ?? [] });
  for (const [k, name] of takenOptional) lifted.push({ id: drivePartId(name), shapes: optional[k]!.shapes });

  const ledOwner = new Map<string, string>();
  slots.forEach((s, k) => {
    const name = takenSlot.get(k);
    if (s.led) ledOwner.set(s.led.join(','), name ? drivePartId(name) : '');
  });
  const leds = model.leds.flatMap((l) => {
    const owner = ledOwner.get(l.p.join(','));
    if (owner === '') return []; // empty bay: no LED
    const p: typeof l.p = lift ? [l.p[0], l.p[1] + lift, l.p[2]] : l.p;
    return [{ ...l, p, part: owner ?? l.part }];
  });

  // Slots are consumed here: the fitted model is final.
  return { model: { parts: lifted, leds, ...(model.view ? { view: model.view } : {}) }, placed };
}

const cache = new Map<string, Fitted>();

/** `fitDrives`, cached by model and drive set so polling keeps the scene's identity stable. */
export function fittedAssembly(key: string, model: AssemblyModel, storage: StorageReport | undefined): Fitted | null {
  if (!storage?.drives.length) return null;
  const sig = `${key}|${storage.drives.map((d) => `${d.name}:${d.kind}`).join(',')}`;
  const hit = cache.get(sig);
  if (hit) return hit;
  if (cache.size >= 256) cache.clear();
  const fitted = fitDrives(model, storage.drives);
  cache.set(sig, fitted);
  return fitted;
}

const KIND_LABEL: Record<StorageDrive['kind'], string> = { nvme: 'NVMe SSD', ssd: 'SATA SSD', hdd: 'Hard drive', sd: 'microSD card', emmc: 'eMMC', usb: 'USB drive', other: 'Drive' };
export const driveKindLabel = (k: StorageDrive['kind']) => KIND_LABEL[k];

/** One Parts-list entry per reported drive. */
export function driveParts(storage: StorageReport | undefined): PartDef[] {
  return (storage?.drives ?? []).map((d) => ({
    id: drivePartId(d.name),
    kind: 'storage',
    label: d.model || `${driveKindLabel(d.kind)} ${d.name}`,
    sub: d.name,
    specs: [
      ['Capacity', capacityStr(d.size)],
      ['Type', `${driveKindLabel(d.kind)}, ${d.name}`],
    ],
  }));
}

/**
 * The Inspector's parts: every part of the profile (a full bay row still describes its bays),
 * then one per reported drive.
 */
export function inspectorParts(profileParts: PartDef[], storage: StorageReport | undefined): PartDef[] {
  return [...profileParts, ...driveParts(storage)];
}

// ---- Storage panel view logic (pure) ----

/** Everything but the last four characters hidden; the length is not revealed either. */
export function maskSerial(serial: string): string {
  const tail = serial.length > 6 ? serial.slice(-4) : '';
  return `•••• ••••${tail ? ` ${tail}` : ''}`;
}

/** Drive capacity the way it is sold: decimal units, e.g. 12 TB, 512 GB. */
export function capacityStr(n: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let i = 0;
  let v = n;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  return `${v >= 100 || Number.isInteger(Math.round(v * 10) / 10) ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

export type DriveMount = { mount: string; used: number | null; available: number | null; via: string };

/** Where a drive's data is reachable: its own mounted partitions, and arrays it belongs to. */
export function driveMounts(d: StorageDrive, storage: StorageReport): { mounts: DriveMount[]; arrays: StorageReport['arrays'] } {
  const names = new Set([d.name, ...d.partitions.map((p) => p.name)]);
  const arrays = storage.arrays.filter((a) => a.members.some((m) => names.has(m)));
  const mounts: DriveMount[] = [
    ...d.partitions.filter((p) => p.mount).map((p) => ({ mount: p.mount!, used: p.used, available: p.available, via: p.name })),
    ...arrays.filter((a) => a.mount).map((a) => ({ mount: a.mount!, used: a.used, available: a.available, via: a.name })),
  ];
  return { mounts, arrays };
}

const within = (p: string, root: string) => p === root || p.startsWith(root === '/' ? '/' : `${root}/`);

/** True when the File hub's root is on one of these mounts (the longest mount wins, as in the kernel). */
export function holdsFilesRoot(mounts: DriveMount[], storage: StorageReport): boolean {
  const root = storage.filesRoot;
  if (!root) return false;
  const all = [...storage.drives.flatMap((d) => d.partitions.map((p) => p.mount)), ...storage.arrays.map((a) => a.mount)].filter((m): m is string => !!m);
  const owner = all.filter((m) => within(root, m)).sort((a, b) => b.length - a.length)[0];
  return !!owner && mounts.some((m) => m.mount === owner);
}

const LEVEL: Record<string, string> = { raid0: 'RAID 0', raid1: 'RAID 1', raid4: 'RAID 4', raid5: 'RAID 5', raid6: 'RAID 6', raid10: 'RAID 10', linear: 'linear' };
export const raidLevel = (l: string) => LEVEL[l] ?? l.toUpperCase();

/** Hours as "9,120 h (1.0 years)". */
export function powerOn(hours: number): string {
  const days = hours / 24;
  const span = days >= 365 ? `${(days / 365).toFixed(1)} years` : `${Math.round(days)} days`;
  return `${Math.round(hours).toLocaleString('en-US')} h (${span})`;
}
