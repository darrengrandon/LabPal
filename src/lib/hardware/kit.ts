import { box, cyl, ink, lettering, type Mat, type Shape, type V3 } from './shapes';
import type { GpuProfile } from './branding';
import type { Cage, CardProfile } from './cards';

/**
 * Reusable component geometry for the procedural assemblies. Millimetres; +z is the front of the
 * device, y is up. Positions are centres unless the name says otherwise.
 */

/** Square axial fan facing ±z: frame bars, rotor disc, hub. */
export function fan(c: V3, size: number, depth: number): Shape[] {
  const [x, y, z] = c;
  const bar = size * 0.08;
  return [
    box([x, y + size / 2 - bar / 2, z], [size, bar, depth], 'fan'),
    box([x, y - size / 2 + bar / 2, z], [size, bar, depth], 'fan'),
    box([x - size / 2 + bar / 2, y, z], [bar, size, depth], 'fan'),
    box([x + size / 2 - bar / 2, y, z], [bar, size, depth], 'fan'),
    cyl([x, y, z], size * 0.43, depth * 0.5, 'plastic', 'z'),
    cyl([x, y, z + depth * 0.02], size * 0.16, depth * 0.62, 'fan', 'z'),
  ];
}

/** Finned heatsink standing on `base` (bottom centre); fins run along z (airflow front → back). */
export function heatsink(base: V3, w: number, h: number, d: number, fins: number): Shape[] {
  const [x, y, z] = base;
  const plate = Math.min(4, h * 0.15);
  const out: Shape[] = [box([x, y + plate / 2, z], [w, plate, d], 'metalDark')];
  const pitch = w / fins;
  for (let i = 0; i < fins; i++) out.push(box([x - w / 2 + pitch * (i + 0.5), y + plate + (h - plate) / 2, z], [pitch * 0.35, h - plate, d], 'metal'));
  return out;
}

/** Memory module standing upright on `base` (bottom centre), long side along z. */
export function dimm(base: V3, len: number, height: number): Shape[] {
  const [x, y, z] = base;
  const chips: Shape[] = [];
  const n = 8;
  for (let i = 0; i < n; i++) {
    const cz = z - len / 2 + (len / n) * (i + 0.5);
    chips.push(box([x + 0.9, y + height * 0.55, cz], [0.8, height * 0.36, len / n - 3], 'package'));
    chips.push(box([x - 0.9, y + height * 0.55, cz], [0.8, height * 0.36, len / n - 3], 'package'));
  }
  return [box([x, y + height / 2, z], [1.2, height, len], 'pcb'), box([x, y + 1.5, z], [1.3, 3, len - 4], 'gold'), ...chips];
}

/** Laptop-style SO-DIMM lying flat on `base`, long side along x. */
export function sodimm(base: V3): Shape[] {
  const [x, y, z] = base;
  return [box([x, y + 0.6, z], [69.6, 1.2, 30], 'pcb'), box([x - 12, y + 1.6, z], [14, 0.8, 11], 'package'), box([x + 12, y + 1.6, z], [14, 0.8, 11], 'package'), box([x, y + 0.65, z + 14], [64, 1.3, 2.4], 'gold')];
}

/** M.2 2280 NVMe stick lying flat: PCB, controller, two NAND packages, screw. */
export function m2(base: V3, along: 'x' | 'z' = 'x'): Shape[] {
  const [x, y, z] = base;
  const L = 80;
  const W = 22;
  const s = (dx: number, w: number, h: number, d: number, m: Mat, dy = 0): Shape =>
    along === 'x' ? box([x + dx, y + dy + h / 2, z], [w, h, d], m) : box([x, y + dy + h / 2, z + dx], [d, h, w], m);
  return [s(0, L, 0.8, W, 'pcb'), s(-L / 2 + 14, 11, 1.0, 11, 'package', 0.8), s(-4, 15, 1.2, 13, 'package', 0.8), s(16, 15, 1.2, 13, 'package', 0.8), s(-L / 2 + 1.5, 3, 0.9, W - 4, 'gold'), s(L / 2 - 1, 5, 1.6, 5, 'metal', 0.8)];
}

/** 3.5″ drive (101.6 × 26.1 × 147) in a carrier whose bezel is the front face at `front`. */
export function drive35(front: V3, carrierW = 104, carrierH = 30): Shape[] {
  const [x, y, z] = front;
  const h = Math.min(26.1, carrierH - 0.4); // a tightly stacked 3U / 2U-12 cage leaves less room
  return [
    box([x, y, z - 2], [carrierW, carrierH, 4], 'plastic'),
    box([x, y, z - 2 - 147 / 2 - 4], [101.6, h, 147], 'metal'),
    box([x, y + carrierH * 0.18, z - 0.1], [carrierW * 0.7, carrierH * 0.3, 0.4], 'slot'),
    box([x, y - h / 2 + 3, z - 2 - 147 / 2 - 4], [102, 1, 140], 'label'),
  ];
}

/** 2.5″ drive (70 × 15 × 100) in a carrier, front face at `front`. */
export function drive25(front: V3, carrierW = 74, carrierH = 17): Shape[] {
  const [x, y, z] = front;
  return [box([x, y, z - 1.5], [carrierW, carrierH, 3], 'plastic'), box([x, y, z - 3 - 50], [70, 15, 100], 'metal'), box([x - carrierW * 0.15, y, z - 0.1], [carrierW * 0.55, carrierH * 0.4, 0.4], 'slot')];
}

/** RJ45 jack whose opening faces `dir` (+1 front, -1 rear); `face` is the face centre. */
export function rj45(face: V3, dir: 1 | -1 = 1, w = 15.9, h = 13.4, d = 21): Shape[] {
  const [x, y, z] = face;
  return [box([x, y, z - (dir * d) / 2], [w, h, d], 'metal'), box([x, y - 1, z + dir * 0.05], [w * 0.75, h * 0.6, 0.1], 'slot')];
}

/** SFP cage, opening facing +z. */
export function sfp(face: V3): Shape[] {
  const [x, y, z] = face;
  return [box([x, y, z - 25], [14.2, 9.8, 50], 'metal'), box([x, y, z + 0.05], [12, 8, 0.1], 'slot')];
}

/** Repeat `make(i)` n times. */
export const times = <T>(n: number, make: (i: number) => T[]): T[] => Array.from({ length: n }, (_, i) => make(i)).flat();

/** One expansion slot pitch, mm. */
export const SLOT_MM = 20.32;

/**
 * A graphics card plugged into a vertical board: the PCB stands out from the board along +x by
 * `height`, runs `length` along +z from the rear bracket at `bracketZ`, and the cooler hangs
 * below the PCB (fans face -y). `slot` is the PCIe slot centre on the board face (x, y).
 * Returns the card's shapes, with the edge that faces the side window at x = slot x + height.
 */
export function gpuCard(g: Pick<GpuProfile, 'shroud' | 'fans' | 'lengthMm' | 'slots' | 'colourway'> & Partial<Pick<GpuProfile, 'brand' | 'model' | 'vram' | 'font' | 'lowProfile'>>, slot: [number, number], bracketZ: number): Shape[] {
  const [sx, sy] = slot;
  // Half-height cards: 68.9 mm bracket, ~64 mm PCB.
  const height = g.lowProfile ? 64 : g.shroud === 'triple-fan' ? 128 : 112;
  const bracketH = height + 8;
  const L = g.lengthMm;
  const T = g.slots * SLOT_MM - 4; // cooler thickness below the PCB
  const x = sx + height / 2;
  const z0 = bracketZ + 4;
  const zc = z0 + L / 2;
  const { shroud, accent, backplate } = g.colourway;
  const out: Shape[] = [
    box([x, sy + 0.8, zc], [height, 1.6, L], 'pcb'),
    box([x, sy + 3.2, zc], [height - 4, 2, L - 6], backplate),
    box([sx + 2, sy - 1, z0 + 45], [4, 2, 85], 'gold'), // edge connector in the slot
    box([sx + bracketH / 2, sy - T / 2, bracketZ + 0.8], [bracketH, T + 8, 1.6], 'metal'), // bracket
    box([x, sy - T / 2 - 0.5, zc], [height, T - 1, L], shroud),
    // The top edge, facing the side window: an accent strip carrying the card's lettering.
    box([sx + height + 0.4, sy - T / 2, zc], [0.8, T * 0.5, L * 0.82], accent),
    ...(g.model && g.font ? [lettering([sx + height + 0.85, sy - T / 2, zc], L * 0.62, T * 0.46, `${g.brand ?? ''} ${g.model}`.trim(), T * 0.16, { font: g.font, face: '+x', sub: g.vram, m: ink(accent) })] : []),
    box([sx + height - 14, sy + 6, z0 + L - 26], [16, 8, 22], 'plastic'), // power connector
  ];
  const bottom = sy - T - 0.6;
  const fanAt = (z: number, r: number, y = bottom, depth = 2) => [cyl([x, y, z], r, depth, 'fan', 'y'), cyl([x, y + (y < sy ? -0.3 : 0.3), z], r * 0.3, depth + 0.6, 'plastic', 'y')];
  switch (g.shroud) {
    case 'single-fan': {
      out.push(...fanAt(z0 + L * 0.45, Math.min(height * 0.42, L * 0.3)));
      break;
    }
    case 'triple-fan':
    case 'dual-fan': {
      const n = g.fans;
      const pitch = L / n;
      const r = Math.min(height * 0.42, pitch * 0.44);
      for (let i = 0; i < n; i++) out.push(...fanAt(z0 + pitch * (i + 0.5), r));
      break;
    }
    case 'founders-passthrough': {
      // One fan under the PCB at the bracket end; the far end is a fin stack air flows straight
      // through, with the second fan on the backplate side.
      const r = height * 0.4;
      out.push(...fanAt(z0 + L * 0.27, r));
      const fz = z0 + L * 0.76;
      for (let i = 0; i < 14; i++) out.push(box([x, sy - T / 2, fz - 40 + i * 6], [height - 10, T + 4, 1], 'metal'));
      out.push(...fanAt(fz, r, sy + 4.6, 1.6));
      break;
    }
    case 'blower': {
      // Radial fan at the far end, sealed shroud, exhaust through the bracket.
      out.push(...fanAt(z0 + L - 40, Math.min(32, height * 0.3)));
      out.push(box([sx + bracketH / 2, sy - T / 2, bracketZ + 2], [height * 0.62, T * 0.6, 1], 'slot'));
      break;
    }
    case 'passive-workstation': {
      // No fans: an open fin channel, front to back.
      for (let i = 0; i < 18; i++) out.push(box([sx + 8 + i * ((height - 16) / 17), sy - T / 2, zc], [1, T - 4, L - 30], 'metal'));
      break;
    }
  }
  return out;
}

/** All-in-one liquid cooler: pump block on the CPU, two hoses to a top-mounted radiator. */
export function aioCooler(cpu: V3, top: number, radiatorZ: number, radiatorLen = 280): Shape[] {
  const [x, y, z] = cpu;
  const ry = top - 18;
  const rx = x + 110; // radiator across the top panel, clear of tall memory
  const hose = (dz: number): Shape[] => [box([x + 22, (y + ry - 14) / 2, z + dz], [9, ry - 14 - y, 9], 'cable'), box([(x + 22 + rx - 50) / 2, ry - 14, z + dz], [rx - 50 - x - 22, 9, 9], 'cable')];
  return [
    box([x + 4, y, z], [6, 56, 56], 'metalDark'),
    cyl([x + 20, y, z], 30, 26, 'chassis', 'x'),
    cyl([x + 33.2, y, z], 24, 0.6, 'metalDark', 'x'),
    ...hose(-12),
    ...hose(12),
    box([rx, ry, radiatorZ], [120, 27, radiatorLen], 'metalDark'),
    ...times(Math.floor(radiatorLen / 140), (i) => [cyl([rx, ry - 26, radiatorZ - radiatorLen / 2 + 70 + i * 140], 58, 25, 'fan', 'y'), cyl([rx, ry - 26.5, radiatorZ - radiatorLen / 2 + 70 + i * 140], 20, 26, 'plastic', 'y')]),
  ];
}

const CAGE: Record<Exclude<Cage, null>, { w: number; h: number; external: boolean }> = {
  'SFP+': { w: 14.2, h: 9.8, external: true },
  SFP28: { w: 14.2, h: 9.8, external: true },
  SFP56: { w: 14.2, h: 9.8, external: true },
  'QSFP+': { w: 18.4, h: 8.5, external: true },
  QSFP28: { w: 18.4, h: 8.5, external: true },
  RJ45: { w: 15.9, h: 13.4, external: true },
  'SFF-8087': { w: 18, h: 7, external: false },
  'SFF-8643': { w: 12, h: 8, external: false },
  'SFF-8654': { w: 22, h: 8, external: false },
};

/**
 * A NIC / HBA / accelerator card in a slot on a vertical board, oriented like `gpuCard`: the PCB
 * lies flat at y = slot y, standing out along +x, running along +z from the bracket. Network
 * cages sit in the bracket; internal SAS connectors on the card's top edge; a passive heatsink
 * over the controller under the PCB. The card is lettered on its upper face.
 */
export function expansionCard(c: Pick<CardProfile, 'ports' | 'cage' | 'lowProfile' | 'lengthMm' | 'name' | 'font' | 'speed'>, slot: [number, number], bracketZ: number): Shape[] {
  const [sx, sy] = slot;
  const h = c.lowProfile ? 64 : 100;
  const L = Math.max(60, c.lengthMm);
  const z0 = bracketZ + 4;
  const zc = z0 + L / 2;
  const out: Shape[] = [
    box([sx + h / 2, sy + 0.8, zc], [h, 1.6, L], 'pcb'),
    box([sx + 2, sy - 1, z0 + 30], [4, 2, 50], 'gold'),
    box([sx + (h + 8) / 2, sy - 4, bracketZ + 0.8], [h + 8, 18, 1.6], 'metal'),
    // Passive heatsink hanging under the PCB: a plate on the controller, fins below it.
    box([sx + h * 0.55, sy - 1, z0 + L * 0.55], [32, 2, 32], 'metalDark'),
    ...times(8, (i) => [box([sx + h * 0.55 - 14 + i * 4, sy - 6.5, z0 + L * 0.55], [1.2, 9, 32], 'metal')]),
  ];
  const spec = c.cage ? CAGE[c.cage] : null;
  if (spec && c.ports) {
    for (let i = 0; i < c.ports; i++) {
      if (spec.external) out.push(box([sx + 16 + i * (spec.w + 4), sy - 1 - spec.h / 2, bracketZ - 10], [spec.w, spec.h, 22], 'metal'), box([sx + 16 + i * (spec.w + 4), sy - 1 - spec.h / 2, bracketZ - 21.05], [spec.w * 0.8, spec.h * 0.7, 0.1], 'slot'));
      else out.push(box([sx + h - 6, sy + 1.6 + spec.h / 2, z0 + 30 + i * (spec.w + 6)], [10, spec.h, spec.w], 'plastic'));
    }
  }
  out.push(lettering([sx + h * 0.4, sy + 1.62, z0 + L * 0.3], Math.min(L * 0.45, 80), h * 0.3, c.name, h * 0.06, { font: c.font, sub: c.speed, rot: 90 }));
  return out;
}
