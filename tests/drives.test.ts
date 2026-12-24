import { describe, expect, it } from 'vitest';
import { ALL_PROFILES, resolveProfile } from '@/lib/hardware/registry';
import { buildAssembly } from '@/lib/hardware/assemblies';
import { drivePartId, fitDrives, fittedAssembly, inspectorParts } from '@/lib/hardware/drives';
import { boundsOf, modelBounds, partBounds, shapeBounds, type AssemblyModel } from '@/lib/hardware/shapes';
import type { StorageDrive } from '@/lib/hardware/storage';
import { demoStorage } from '@/server/demo/storage';
import { DEMO_HOSTS } from '@/server/demo/seed';

const drive = (name: string, kind: StorageDrive['kind']): StorageDrive => ({ name, device: `/dev/${name}`, kind, interface: '', model: name, brand: null, serial: null, size: 1, removable: false, temp: null, smart: 'unknown', raid: null, partitions: [] });
const profile = (id: string) => ALL_PROFILES.find((p) => p.id === id)!;

/** Overlap volume between two parts, shape by shape (parts can be split across many bays). */
function overlaps(m: AssemblyModel, a: string, b: string) {
  const shapes = (id: string) => m.parts.filter((p) => p.id === id).flatMap((p) => p.shapes.map(shapeBounds));
  let total = 0;
  for (const x of shapes(a))
    for (const y of shapes(b)) {
      let v = 1;
      for (let i = 0; i < 3; i++) v *= Math.max(0, Math.min(x.max[i]!, y.max[i]!) - Math.max(x.min[i]!, y.min[i]!));
      total += v;
    }
  return total;
}

describe('fitDrives', () => {
  it('NAS: four HDDs fill the four bays; LEDs follow the drives', () => {
    const base = buildAssembly(profile('synology-ds923plus'));
    const { model, placed } = fitDrives(base, ['sata1', 'sata2', 'sata3', 'sata4'].map((n) => drive(n, 'hdd')));
    expect([...placed].sort()).toEqual(['sata1', 'sata2', 'sata3', 'sata4']);
    const ids = new Set(model.parts.map((p) => p.id));
    for (const n of ['sata1', 'sata2', 'sata3', 'sata4']) expect(ids.has(drivePartId(n))).toBe(true);
    expect(model.leds.filter((l) => l.part.startsWith('drive:'))).toHaveLength(4);
    expect(model.leds.some((l) => l.part === 'bays')).toBe(false);
    expect(model.slots).toBeUndefined();
  });

  it('empty bays become blank caddies with no LED', () => {
    const base = buildAssembly(profile('synology-ds923plus'));
    const { model } = fitDrives(base, [drive('sata1', 'hdd')]);
    const bays = model.parts.filter((p) => p.id === 'bays');
    expect(bays).toHaveLength(3);
    const full = base.parts.filter((p) => p.id === 'bays')[0]!.shapes.length;
    for (const b of bays) expect(b.shapes.length).toBeLessThan(full);
    expect(model.leds.filter((l) => l.part === 'bays')).toHaveLength(0);
  });

  it('Pi 5: microSD in its slot, NVMe on the optional base, board lifted', () => {
    const base = buildAssembly(profile('raspberry-pi-5'));
    const { model, placed } = fitDrives(base, [drive('nvme0n1', 'nvme'), drive('mmcblk0', 'sd')]);
    expect([...placed].sort()).toEqual(['mmcblk0', 'nvme0n1']);
    const pb = partBounds(model);
    const nvme = pb.get(drivePartId('nvme0n1'))!;
    const soc = pb.get('soc')!;
    expect(nvme.max[1]).toBeLessThan(soc.min[1]);
    expect(soc.min[1]).toBeGreaterThan(partBounds(base).get('soc')!.min[1] + 10);
    expect(modelBounds(model).min[1]).toBeGreaterThanOrEqual(0);
    // Without an NVMe drive there is no base.
    const sdOnly = fitDrives(base, [drive('mmcblk0', 'sd')]).model;
    expect(modelBounds(sdOnly).max[1]).toBeCloseTo(modelBounds(base).max[1]);
  });

  it('server: NVMe boot pair goes to the boot card when the bays are 3.5″, HDDs to bays', () => {
    const base = buildAssembly(profile('dell-poweredge-r740'));
    const { model, placed } = fitDrives(base, [drive('nvme0n1', 'nvme'), drive('nvme1n1', 'nvme'), ...['sda', 'sdb', 'sdc', 'sdd'].map((n) => drive(n, 'hdd'))]);
    expect(placed.size).toBe(6);
    expect(model.parts.filter((p) => p.id === 'bays')).toHaveLength(4);
  });

  it('USB and eMMC are listed but not drawn; too many drives overflow to the list', () => {
    const base = buildAssembly(profile('synology-ds923plus'));
    const drives = [drive('sdx', 'usb'), drive('mmcblk1', 'emmc'), ...Array.from({ length: 6 }, (_, i) => drive(`sd${'abcdef'[i]}`, 'hdd'))];
    const { model, placed } = fitDrives(base, drives);
    expect(placed.size).toBe(4);
    const parts = inspectorParts(profile('synology-ds923plus').parts, { drives, arrays: [] });
    expect(parts.filter((p) => p.id.startsWith('drive:'))).toHaveLength(8);
    // The bays keep their entry (and specs) even when every bay is full.
    expect(parts.some((p) => p.id === 'bays')).toBe(true);
    expect(model.parts.some((p) => p.id === 'bays')).toBe(false);
  });

  it('every demo host: drives placed without colliding with the hardware around them', () => {
    for (const h of DEMO_HOSTS) {
      const storage = demoStorage(h.id, h.disks, () => 0.5);
      if (!storage) continue;
      const { profile: p } = resolveProfile({ model: h.model, archetype: h.archetype });
      const fitted = fittedAssembly(p.id, buildAssembly(p), storage)!;
      // External (USB) drives stand on the peripheral dock beside the case, never in a bay.
      const internal = storage.drives.filter((d) => d.kind !== 'usb');
      expect(fitted.placed.size, h.id).toBe(internal.length);
      for (const d of storage.drives.filter((x) => x.kind === 'usb')) expect(fitted.placed.has(d.name), `${h.id} ${d.name}`).toBe(false);
      const ids = [...new Set(fitted.model.parts.map((x) => x.id).filter((x): x is string => !!x))];
      for (const d of ids.filter((x) => x.startsWith('drive:')))
        for (const other of ids.filter((x) => x !== d)) expect(overlaps(fitted.model, d, other), `${h.id} ${d} × ${other}`).toBeLessThanOrEqual(2);
      expect(modelBounds(fitted.model).min[1], h.id).toBeGreaterThanOrEqual(-1e-9);
    }
  });

  it('is cached per drive set (stable identity across polls)', () => {
    const p = profile('synology-ds923plus');
    const s = { drives: [drive('sata1', 'hdd')], arrays: [] };
    expect(fittedAssembly(p.id, buildAssembly(p), s)).toBe(fittedAssembly(p.id, buildAssembly(p), { ...s, drives: [{ ...s.drives[0]!, temp: 40 }] }));
    expect(fittedAssembly(p.id, buildAssembly(p), undefined)).toBeNull();
    expect(boundsOf(fittedAssembly(p.id, buildAssembly(p), s)!.model.parts.flatMap((x) => x.shapes)).min[1]).toBeGreaterThanOrEqual(0);
  });
});

describe('storage panel helpers', async () => {
  const { capacityStr, driveMounts, holdsFilesRoot, maskSerial, powerOn, raidLevel } = await import('@/lib/hardware/drives');
  it('masks serials to the last four, hiding the length', () => {
    expect(maskSerial('S64DNX0T712345K')).toBe('•••• •••• 345K');
    expect(maskSerial('5QG1H7KX')).toBe('•••• •••• H7KX');
    expect(maskSerial('ABC123')).toBe('•••• ••••');
    expect(maskSerial('')).toBe('•••• ••••');
  });
  it('capacity in decimal units', () => {
    expect([12e12, 500e9, 64e9, 512110190592, 960e9, 1.92e12, 4e12, 999].map(capacityStr)).toEqual(['12 TB', '500 GB', '64 GB', '512 GB', '960 GB', '1.9 TB', '4 TB', '999 B']);
  });
  it('mounts via partitions and arrays; File hub link only on the mount that holds it', () => {
    const vault = demoStorage('vault', [{ mount: '/volume1', size: 32e12, frac: 0.5 }], () => 0.5)!;
    const d = vault.drives[0]!;
    const { mounts, arrays } = driveMounts(d, vault);
    expect(arrays.map((a) => a.name)).toEqual(['md0', 'md2']);
    expect(mounts.map((m) => m.mount)).toEqual(['/', '/volume1']);
    expect(holdsFilesRoot(mounts, vault)).toBe(true);
    expect(holdsFilesRoot(mounts.filter((m) => m.mount === '/'), vault)).toBe(false);
    expect(holdsFilesRoot(mounts, { ...vault, filesRoot: null })).toBe(false);
    // /volume10 is not under /volume1 (prefix trap); it lives on / instead.
    expect(holdsFilesRoot(mounts.filter((m) => m.mount === '/volume1'), { ...vault, filesRoot: '/volume10/files' })).toBe(false);
    expect(holdsFilesRoot(mounts, { ...vault, filesRoot: '/volume10/files' })).toBe(true);
    const pi = demoStorage('pi-witness', [], () => 0.5)!;
    expect(holdsFilesRoot(driveMounts(pi.drives[0]!, pi).mounts, { ...pi, filesRoot: '/srv/data/files' })).toBe(false);
    expect(holdsFilesRoot(driveMounts(pi.drives[1]!, pi).mounts, { ...pi, filesRoot: '/srv/data/files' })).toBe(true);
  });
  it('labels', () => {
    expect(raidLevel('raid5')).toBe('RAID 5');
    expect(powerOn(9120)).toBe('9,120 h (1.0 years)');
    expect(powerOn(48)).toBe('48 h (2 days)');
  });
});

describe('no drives', () => {
  it('a host that reports no storage, or an empty drive list, keeps its base model and profile parts', () => {
    for (const p of ALL_PROFILES) {
      const base = buildAssembly(p);
      for (const storage of [undefined, { drives: [], arrays: [], scans: [], filesRoot: null }]) {
        expect(fittedAssembly(p.id, base, storage), p.id).toBeNull();
        expect(inspectorParts(p.parts, storage)).toEqual(p.parts);
      }
      const { model, placed } = fitDrives(base, []);
      expect(placed.size, p.id).toBe(0);
      expect(model.parts.length, p.id).toBeGreaterThan(0);
    }
  });
});
