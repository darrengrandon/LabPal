import { describe, expect, it } from 'vitest';
import { resolveProfile } from '@/lib/hardware/registry';
import { buildAssembly, hostBranding } from '@/lib/hardware/assemblies';
import { brandedParts, type BrandInput } from '@/lib/hardware/branding';
import { fitDrives } from '@/lib/hardware/drives';
import { partBounds, type V3 } from '@/lib/hardware/shapes';
import { explodeOffsets, heatAmount, heatBand, shifted, thermalReadings, thermalTints, type PartInfo } from '@/lib/hardware/views';
import type { StorageDrive } from '@/lib/hardware/storage';
import type { HostView, Telemetry } from '@/lib/types';

const drive = (name: string, kind: StorageDrive['kind'], temp: number | null = null): StorageDrive => ({ name, device: `/dev/${name}`, kind, interface: '', model: 'X', brand: null, serial: null, size: 1e12, removable: false, temp, smart: 'unknown', raid: null, partitions: [] });
const tele = (over: Partial<Telemetry> = {}): Telemetry => ({ cpu: 10, memUsed: 1, memTotal: 2, temp: 64, rx: 0, tx: 0, linkUp: true, uptimeSec: 1, load: null, disks: [], ...over });
const hostOf = (telemetry: Telemetry | null) => ({ id: 'h', name: 'h', status: 'up', heat: 0.5, telemetry }) as unknown as HostView;

function setup(model: string, archetype: Parameters<typeof resolveProfile>[0]['archetype'], hw: BrandInput = {}, drives: StorageDrive[] = []) {
  const { profile } = resolveProfile({ model, archetype });
  const fitted = fitDrives(buildAssembly(profile, hw), drives).model;
  const parts: PartInfo[] = [...brandedParts(profile.parts, hostBranding(profile, hw)), ...drives.map((d) => ({ id: `drive:${d.name}`, kind: 'storage', label: d.name }))];
  return { profile, model: fitted, parts };
}

describe('exploded view', () => {
  it('lifts the cooler off the processor, slides front drives out, and leaves the board in place', () => {
    const { model, parts } = setup('Synology DS923+', 'nas', {}, [drive('sata1', 'hdd')]);
    const o = explodeOffsets(model, parts);
    expect(o['drive:sata1']).toEqual([0, 0, expect.any(Number)]);
    expect(o['drive:sata1']![2]).toBeGreaterThan(0);
    expect(o.board).toBeUndefined();
    expect(o.cpu).toBeUndefined();
  });

  it('a server lifts its riser cards and GPU straight up; a tower pulls its graphics card out of the slot', () => {
    const server = setup('PowerEdge R740', 'rack2u', { gpus: [{ vendor: 'NVIDIA Corporation', subVendor: '', model: 'TU104GL [Tesla T4]', vramMb: 15360 }] });
    expect(explodeOffsets(server.model, server.parts).gpu).toEqual([0, expect.any(Number), 0]);
    const tower = setup('', 'tower', { gpus: [{ vendor: 'NVIDIA Corporation', subVendor: 'NVIDIA Corporation', model: 'AD104 [GeForce RTX 4070 SUPER]', vramMb: 12282 }] });
    const g = explodeOffsets(tower.model, tower.parts).gpu!;
    expect(g.some((v) => v !== 0)).toBe(true);
    expect(g[1]).toBeGreaterThanOrEqual(0);
  });

  it('the mini PC fan / heatsink over the CPU comes off; nothing moves below the floor', () => {
    for (const [m, a] of [
      ['LENOVO ThinkCentre M720q', 'minipc'],
      ['Raspberry Pi 5 Model B', 'sbc'],
      ['PowerEdge R640', 'rack1u'],
      ['UniFi USW-24-PoE', 'switch'],
      ['', 'tower'],
    ] as const) {
      const { model, parts } = setup(m, a, {}, [drive('nvme0n1', 'nvme')]);
      const o = explodeOffsets(model, parts);
      for (const [id, b] of partBounds(model)) expect(shifted(b, o[id]).min[1], `${m} ${id}`).toBeGreaterThanOrEqual(-0.01);
      if (a === 'minipc') expect(Object.keys(o)).toContain(parts.find((p) => p.kind === 'cooling')!.id);
    }
  });

  it('shifted moves bounds, and is a no-op without an offset', () => {
    const b = { min: [0, 0, 0] as V3, max: [1, 1, 1] as V3 };
    expect(shifted(b, [0, 2, 0])).toEqual({ min: [0, 2, 0], max: [1, 3, 1] });
    expect(shifted(b, undefined)).toBe(b);
  });
});

describe('thermal view', () => {
  it('reads the CPU sensor, drive temperatures and hwmon chips, each on its own part', () => {
    const { parts } = setup('PowerEdge R740', 'rack2u', { pci: [{ address: '0000:3b:00.0', vendorId: '15b3', deviceId: '1015', classId: '020000', inSlot: true }], gpus: [{ vendor: 'NVIDIA Corporation', subVendor: '', model: 'TU104GL [Tesla T4]', vramMb: 15360 }] }, [drive('nvme0n1', 'nvme', 48), drive('sda', 'ssd', null)]);
    const t = tele({ storage: { drives: [drive('nvme0n1', 'nvme', 48), drive('sda', 'ssd', null)], arrays: [], smartAvailable: true } as never, hw: { temps: [{ chip: 'mlx5', label: 'asic', c: 71 }, { chip: 'nvidia', label: '', c: 55 }, { chip: 'acpitz', label: '', c: 30 }] } });
    const r = thermalReadings(parts, hostOf(t));
    expect(r.map((x) => [x.part, x.c])).toEqual([
      ['cpu', 64],
      ['drive:nvme0n1', 48],
      ['card:0000:3b:00', 71],
      ['gpu', 55],
    ]);
  });

  it('no telemetry or no sensors: no readings, no tint', () => {
    const { parts } = setup('Raspberry Pi 5 Model B', 'sbc');
    expect(thermalReadings(parts, hostOf(null))).toEqual([]);
    expect(thermalReadings(parts, hostOf(tele({ temp: null })))).toEqual([]);
    expect(thermalTints([])).toEqual({});
  });

  it('a matte ramp from 30 to 90 °C, with a word for each band', () => {
    expect([heatAmount(20), heatAmount(60), heatAmount(120)]).toEqual([0, 0.5, 1]);
    expect(thermalTints([{ part: 'cpu', label: 'CPU', c: 90, source: '' }]).cpu).toBeCloseTo(0.9);
    expect([heatBand(40), heatBand(60), heatBand(75), heatBand(88)]).toEqual(['Cool', 'Normal', 'Warm', 'Hot']);
  });
});
