import { archetypeInfo, type Archetype, type RackView } from './types';

/** Camera presets: direction from the scene centre towards the camera (front faces +z). */
export type CameraPreset = 'front' | 'rear' | 'iso';
export const CAMERA_DIRS: Record<CameraPreset, [number, number, number]> = {
  front: [0, 0.2, 1],
  rear: [0, 0.2, -1],
  iso: [0.38, 0.42, 1],
};
export type CameraView = { preset: CameraPreset; token: number };

/** Scene units: 1 = 10 cm. Fronts of all equipment sit on the z = 0 plane. */
export const U = 0.4445;
const RACK_BASE = 0.35; // plinth height
const RACK_TOP = 0.3;

export const RACK_DIMS = {
  '19': { outer: 6.0, inner: 4.5, device: 4.4, ear: 0.22, depth: 8 },
  '10': { outer: 3.1, inner: 2.3, device: 2.2, ear: 0.12, depth: 4.6 },
} as const;

export const DESK_SIZES: Record<'sbc' | 'minipc' | 'nas' | 'tower', [number, number, number]> = {
  sbc: [0.94, 0.32, 0.66],
  minipc: [1.82, 0.36, 1.78],
  nas: [1.66, 2.24, 2.3],
  tower: [2.0, 4.4, 4.5],
};

export type LayoutHost = { id: string; archetype: Archetype; rackId: string | null; rackU: number | null };
export type PlacedDevice = {
  id: string;
  archetype: Archetype;
  pos: [number, number, number]; // center
  size: [number, number, number];
  rackWidth: '10' | '19' | null;
  rackU: number | null;
};
export type PlacedRack = {
  id: string;
  name: string;
  width: '10' | '19';
  units: number;
  pos: [number, number, number]; // center of footprint at floor
  size: [number, number, number];
  implicit: boolean;
};
export type SceneLayout = { racks: PlacedRack[]; devices: PlacedDevice[]; min: [number, number, number]; max: [number, number, number] };

/** Pure: positions racks, rack-mounted devices (by U) and desk devices beside them. */
export function layoutScene(hosts: LayoutHost[], racksIn: RackView[]): SceneLayout {
  const rackHosts = hosts.filter((h) => archetypeInfo(h.archetype).rack);
  const deskHosts = hosts.filter((h) => !archetypeInfo(h.archetype).rack);
  const racks: RackView[] = [...racksIn];
  const needsImplicit = rackHosts.some((h) => !h.rackId || !racks.find((r) => r.id === h.rackId));
  if (needsImplicit && racks.length === 0) {
    const need = rackHosts.reduce((s, h) => s + archetypeInfo(h.archetype).units, 0);
    racks.push({ id: '__auto', name: 'Rack', width: '19', units: Math.max(12, need + 2) });
  }

  const placedRacks: PlacedRack[] = [];
  let x = 0;
  for (const r of racks) {
    const d = RACK_DIMS[r.width];
    const h = RACK_BASE + r.units * U + RACK_TOP;
    placedRacks.push({ id: r.id, name: r.name, width: r.width, units: r.units, pos: [x + d.outer / 2, 0, -d.depth / 2], size: [d.outer, h, d.depth], implicit: r.id === '__auto' });
    x += d.outer + 1.5;
  }

  const devices: PlacedDevice[] = [];
  const used = new Map<string, Set<number>>(placedRacks.map((r) => [r.id, new Set()]));
  const fits = (rackId: string, u: number, units: number, total: number) => {
    if (u < 1 || u + units - 1 > total) return false;
    const s = used.get(rackId)!;
    for (let i = u; i < u + units; i++) if (s.has(i)) return false;
    return true;
  };
  // Explicit positions first, then auto-placed from the bottom up.
  const ordered = [...rackHosts].sort((a, b) => (a.rackU === null ? 1 : 0) - (b.rackU === null ? 1 : 0) || (a.rackU ?? 0) - (b.rackU ?? 0));
  for (const h of ordered) {
    const units = archetypeInfo(h.archetype).units;
    const rack = placedRacks.find((r) => r.id === h.rackId) ?? placedRacks[0]!;
    let u = h.rackU && fits(rack.id, h.rackU, units, rack.units) ? h.rackU : null;
    for (let cand = 1; u === null && cand <= rack.units - units + 1; cand++) if (fits(rack.id, cand, units, rack.units)) u = cand;
    if (u === null) continue; // rack full: device is listed but not drawn
    for (let i = u; i < u + units; i++) used.get(rack.id)!.add(i);
    const d = RACK_DIMS[rack.width];
    const height = units * U - 0.03;
    const depth = d.depth * 0.82;
    devices.push({
      id: h.id,
      archetype: h.archetype,
      pos: [rack.pos[0], RACK_BASE + (u - 1) * U + (units * U) / 2, -depth / 2 - 0.12],
      size: [d.device, height, depth],
      rackWidth: rack.width,
      rackU: u,
    });
  }

  // Desk devices: a row to the right of the racks, wrapping every 5.
  const startX = placedRacks.length ? x + 0.5 : 0;
  let cx = startX;
  let row = 0;
  deskHosts.forEach((h, i) => {
    if (i > 0 && i % 5 === 0) {
      row++;
      cx = startX;
    }
    const size = DESK_SIZES[h.archetype as keyof typeof DESK_SIZES] ?? DESK_SIZES.minipc;
    devices.push({ id: h.id, archetype: h.archetype, pos: [cx + size[0] / 2, size[1] / 2, -size[2] / 2 - row * 6], size, rackWidth: null, rackU: null });
    cx += size[0] + 1.1;
  });

  const min: [number, number, number] = [Infinity, 0, Infinity];
  const max: [number, number, number] = [-Infinity, 0, -Infinity];
  for (const b of [...placedRacks, ...devices]) {
    for (let k = 0; k < 3; k++) {
      const lo = k === 1 ? b.pos[1] - (('implicit' in b) ? 0 : b.size[1] / 2) : b.pos[k]! - b.size[k]! / 2;
      const hi = k === 1 ? (('implicit' in b) ? b.size[1] : b.pos[1] + b.size[1] / 2) : b.pos[k]! + b.size[k]! / 2;
      min[k] = Math.min(min[k]!, lo);
      max[k] = Math.max(max[k]!, hi);
    }
  }
  if (!Number.isFinite(min[0])) return { racks: placedRacks, devices, min: [-2, 0, -2], max: [2, 2, 2] };
  return { racks: placedRacks, devices, min, max };
}
