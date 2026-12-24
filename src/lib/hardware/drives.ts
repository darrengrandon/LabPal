import type { PartDef } from './registry';
import { box, boundsOf, ink, lettering, raised, shapeBounds, type AssemblyModel, type DriveForm, type Shape } from './shapes';
import { driveBranding, driveLine } from './branding';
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

/**
 * A drive's printed label (model, capacity under a rule) on the outward face of its thinnest
 * side, in the ink that reads on whatever it is printed on. A known product line also gets its
 * label sticker in the line's colour (WD Red, IronWolf silver, black Samsung / WD Black).
 */
function labelShapes(shapes: Shape[], d: StorageDrive): Shape[] {
  const solid = shapes.filter((s) => s.t !== 'text');
  if (!solid.length) return [];
  const b = boundsOf(solid);
  const size = [0, 1, 2].map((i) => b.max[i]! - b.min[i]!) as [number, number, number];
  const mid = [0, 1, 2].map((i) => (b.max[i]! + b.min[i]!) / 2) as [number, number, number];
  const thin = size.indexOf(Math.min(...size));
  const area = (s: Shape) => {
    const sb = shapeBounds(s);
    return [0, 1, 2].filter((k) => k !== thin).reduce((v, k) => v * (sb.max[k]! - sb.min[k]!), 1);
  };
  const outer = solid.reduce((a, s) => (area(s) > area(a) ? s : a));
  const brand = driveBranding(d, capacityStr);
  const sticker = brand.line ? brand.accent : null;
  const o = { font: brand.font, sub: brand.sub, m: ink(sticker ?? outer.m) };
  const at = (k: number) => b.max[k]! + 0.03;
  const film = (k: number) => b.max[k]! + 0.012;
  if (thin === 1) {
    const along = size[0] >= size[2];
    const [w, dd] = along ? [size[0] * 0.8, size[2] * 0.5] : [size[2] * 0.8, size[0] * 0.5];
    const back = sticker ? [box([mid[0], film(1), mid[2]], along ? [w * 1.04, 0.02, dd * 1.2] : [dd * 1.2, 0.02, w * 1.04], sticker)] : [];
    return [...back, lettering([mid[0], at(1), mid[2]], w, dd, brand.label, dd * 0.3, { ...o, rot: along ? 0 : 90 })];
  }
  if (thin === 0) return [...(sticker ? [box([film(0), mid[1], mid[2]], [0.02, size[1] * 0.62, size[2] * 0.84], sticker)] : []), lettering([at(0), mid[1], mid[2]], size[2] * 0.8, size[1] * 0.55, brand.label, size[1] * 0.17, { ...o, face: '+x' })];
  return [...(sticker ? [box([mid[0], mid[1], film(2)], [size[0] * 0.84, size[1] * 0.62, 0.02], sticker)] : []), lettering([mid[0], mid[1], at(2)], size[0] * 0.8, size[1] * 0.55, brand.label, size[1] * 0.17, { ...o, face: '+z' })];
}

/** The printed lettering alone (see `labelShapes`). */
export const driveLabel = (shapes: Shape[], d: StorageDrive): Shape | null => labelShapes(shapes, d).find((s) => s.t === 'text') ?? null;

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
  const byName = new Map(drives.map((d) => [d.name, d]));
  const labelled = parts.map((p, entry) => {
    const name = takenSlot.get(bySlotEntry.get(entry) ?? -1);
    const label = name ? labelShapes(p.shapes, byName.get(name)!) : [];
    return label.length ? { ...p, shapes: [...p.shapes, ...label] } : p;
  });
  const lifted = lift ? labelled.map((p) => ({ ...p, shapes: p.shapes.map((s) => raised(s, lift)) })) : labelled;

  const carriers = new Set([...takenOptional.keys()].map((k) => optional[k]!.carrier));
  for (const c of carriers) lifted.push({ id: null, shapes: model.optional!.carriers[c] ?? [] });
  for (const [k, name] of takenOptional) {
    const shapes = optional[k]!.shapes;
    lifted.push({ id: drivePartId(name), shapes: [...shapes, ...labelShapes(shapes, byName.get(name)!)] });
  }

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
  return { model: { parts: lifted, leds, ...(model.view ? { view: model.view } : {}), ...(model.shell ? { shell: model.shell } : {}) }, placed };
}

const cache = new Map<string, Fitted>();

/** `fitDrives`, cached by model and drive set so polling keeps the scene's identity stable. */
export function fittedAssembly(key: string, model: AssemblyModel, storage: StorageReport | undefined): Fitted | null {
  if (!storage?.drives.length) return null;
  const sig = `${key}|${storage.drives.map((d) => `${d.name}:${d.kind}:${d.model}:${d.brand ?? ''}:${d.size}`).join(',')}`;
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
      ...((): [string, string][] => {
        const known = driveLine(d.model, d.brand);
        return known ? [['Product line', known.line]] : [];
      })(),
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
