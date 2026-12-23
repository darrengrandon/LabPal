import { box, cyl, type Mat, type Shape, type V3 } from './shapes';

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
  return [
    box([x, y, z - 2], [carrierW, carrierH, 4], 'plastic'),
    box([x, y, z - 2 - 147 / 2 - 4], [101.6, 26.1, 147], 'metal'),
    box([x, y + carrierH * 0.18, z - 0.1], [carrierW * 0.7, carrierH * 0.3, 0.4], 'slot'),
    box([x, y - 26.1 / 2 + 3, z - 2 - 147 / 2 - 4], [102, 1, 140], 'label'),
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
