import { box, cyl, ink, lettering, rbox, type Mat, type Shape, type V3 } from './shapes';
import type { GpuProfile } from './branding';
import type { Cage, CardProfile } from './cards';

/**
 * Reusable component geometry for the procedural assemblies. Millimetres; +z is the front of the
 * device, y is up. Positions are centres unless the name says otherwise.
 */

/**
 * Square axial fan facing ±z: frame bars with corner screw bosses, seven swept blades round the
 * motor hub, and a centre cap. Blades are flat paddles turned about z, skewed off the radius so
 * the set reads as swept rather than as spokes.
 */
export function fan(c: V3, size: number, depth: number, blades = 7): Shape[] {
  const [x, y, z] = c;
  const bar = size * 0.08;
  const r = size * 0.45;
  const hub = size * 0.17;
  const out: Shape[] = [
    box([x, y + size / 2 - bar / 2, z], [size, bar, depth], 'fan'),
    box([x, y - size / 2 + bar / 2, z], [size, bar, depth], 'fan'),
    box([x - size / 2 + bar / 2, y, z], [bar, size, depth], 'fan'),
    box([x + size / 2 - bar / 2, y, z], [bar, size, depth], 'fan'),
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sy) => cyl([x + sx * (size / 2 - bar), y + sy * (size / 2 - bar), z], bar * 0.9, depth, 'fan', 'z'))),
    cyl([x, y, z], hub, depth * 0.62, 'fan', 'z'),
    cyl([x, y, z + depth * 0.32], hub * 0.7, 0.4, 'plastic', 'z'),
  ];
  const len = r - hub;
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2;
    const m = hub + len / 2;
    out.push({ t: 'box', p: [x + Math.cos(a) * m, y + Math.sin(a) * m, z], s: [len, r * 0.44, depth * 0.18], m: 'fan', rz: a + 0.55 });
  }
  return out;
}

/**
 * Perforated vent on a face looking along ±z: round holes on a staggered (hex) grid inside a
 * w × h area, or inside a circle of diameter w when `round` (a fan grille).
 */
export function perforation(c: V3, w: number, h: number, pitch: number, hole: number, round = false): Shape[] {
  const [x, y, z] = c;
  const out: Shape[] = [];
  const rows = Math.floor(h / (pitch * 0.866));
  const cols = Math.floor(w / pitch);
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const px = x - w / 2 + pitch * (i + 0.5 + (j % 2) * 0.5);
      const py = y - h / 2 + pitch * 0.866 * (j + 0.5);
      if (px > x + w / 2 - hole) continue;
      if (round && Math.hypot(px - x, py - y) > w / 2 - hole) continue;
      out.push(cyl([px, py, z], hole / 2, 0.12, 'slot', 'z'));
    }
  return out;
}

/** Finned heatsink standing on `base` (bottom centre); fins run along z (airflow front → back). */
export function heatsink(base: V3, w: number, h: number, d: number, fins: number): Shape[] {
  const [x, y, z] = base;
  const plate = Math.min(4, h * 0.16);
  const out: Shape[] = [
    rbox([x, y + plate / 2, z], [w, plate, d], 'metalDark', Math.min(0.8, plate * 0.2)),
  ];
  // Embedded bare copper heatpipe saddles running across the base for thermal contrast.
  const pipes = w >= 60 ? 4 : w >= 36 ? 2 : 0;
  for (let i = 0; i < pipes; i++) {
    const px = x - w * 0.3 + (pipes > 1 ? (i * w * 0.6) / (pipes - 1) : 0);
    out.push(cyl([px, y + plate + 1.1, z], 1.6, d - 2, 'copper', 'z'));
  }
  // Dense stamped aluminium fin stack.
  const n = Math.max(8, Math.round(fins * 1.8));
  const pitch = w / n;
  for (let i = 0; i < n; i++) {
    out.push(box([x - w / 2 + pitch * (i + 0.5), y + plate + (h - plate) / 2, z], [pitch * 0.32, h - plate, d], 'metal'));
  }
  return out;
}

/** Memory module standing upright on `base` (bottom centre), long side along z. */
export function dimm(base: V3, len: number, height: number): Shape[] {
  const [x, y, z] = base;
  const chips: Shape[] = [];
  const n = 8;
  for (let i = 0; i < n; i++) {
    const cz = z - len / 2 + (len / n) * (i + 0.5);
    chips.push(box([x + 0.9, y + height * 0.56, cz], [0.8, height * 0.36, len / n - 3], 'package'));
    chips.push(box([x - 0.9, y + height * 0.56, cz], [0.8, height * 0.36, len / n - 3], 'package'));
  }
  // Discrete instanced gold edge contact fingers along the bottom edge.
  const fingers: Shape[] = [];
  const fCount = 24;
  for (let i = 0; i < fCount; i++) {
    const fz = z - (len - 8) / 2 + (i / (fCount - 1)) * (len - 8);
    fingers.push(box([x, y + 1.4, fz], [1.36, 2.8, 1.8], 'gold'));
  }
  // Socket retention latches at both ends.
  const latches: Shape[] = [
    box([x, y + 3.4, z - len / 2 - 1.2], [2.4, 6.8, 2.2], 'plasticLight'),
    box([x, y + 3.4, z + len / 2 + 1.2], [2.4, 6.8, 2.2], 'plasticLight'),
  ];
  return [box([x, y + height / 2, z], [1.2, height, len], 'pcb'), ...fingers, ...chips, ...latches];
}

/** Empty DIMM socket rail with end retention latches (drawn for unpopulated RAM slots). */
export function emptyDimmSlot(base: V3, len: number): Shape[] {
  const [x, y, z] = base;
  return [
    box([x, y + 2.4, z], [3.2, 4.8, len], 'plastic'),
    box([x, y + 4.85, z], [1.1, 0.2, len - 6], 'slot'),
    box([x, y + 3.4, z - len / 2 - 1.2], [2.6, 6.8, 2.2], 'plasticLight'),
    box([x, y + 3.4, z + len / 2 + 1.2], [2.6, 6.8, 2.2], 'plasticLight'),
  ];
}

/** Laptop-style SO-DIMM lying flat on `base`, long side along x. */
export function sodimm(base: V3): Shape[] {
  const [x, y, z] = base;
  const chips: Shape[] = [-22, -7.5, 7.5, 22].map((dx) => box([x + dx, y + 1.6, z - 2], [11.5, 0.8, 11.5], 'package'));
  const fingers: Shape[] = [];
  for (let i = 0; i < 16; i++) {
    fingers.push(box([x - 30 + i * 4, y + 0.65, z + 14.1], [2.2, 1.32, 2.2], 'gold'));
  }
  const clips: Shape[] = [
    box([x - 35.2, y + 1.0, z - 4], [1.2, 1.6, 14], 'steel'),
    box([x + 35.2, y + 1.0, z - 4], [1.2, 1.6, 14], 'steel'),
  ];
  return [box([x, y + 0.6, z], [69.6, 1.2, 30], 'pcb'), ...chips, ...fingers, ...clips];
}

/** Empty SO-DIMM socket frame with stainless side clip arms. */
export function emptySodimmSlot(base: V3): Shape[] {
  const [x, y, z] = base;
  return [
    box([x, y + 1.4, z + 13.5], [68, 2.8, 4.2], 'plastic'),
    box([x, y + 1.4, z + 15.6], [64, 1.2, 0.3], 'slot'),
    box([x - 35.2, y + 1.0, z - 4], [1.2, 1.6, 14], 'steel'),
    box([x + 35.2, y + 1.0, z - 4], [1.2, 1.6, 14], 'steel'),
  ];
}

/** M.2 2280 NVMe stick lying flat: PCB, controller, two NAND packages, gold fingers, SMD caps, screw. */
export function m2(base: V3, along: 'x' | 'z' = 'x'): Shape[] {
  const [x, y, z] = base;
  const L = 80;
  const W = 22;
  const s = (dx: number, w: number, h: number, d: number, m: Mat, dy = 0, dz = 0): Shape =>
    along === 'x'
      ? box([x + dx, y + dy + h / 2, z + dz], [w, h, d], m)
      : box([x + dz, y + dy + h / 2, z + dx], [d, h, w], m);
  const fingers: Shape[] = [];
  for (let i = 0; i < 8; i++) {
    fingers.push(s(-L / 2 + 1.6, 3.0, 0.92, 1.4, 'gold', 0, -7.5 + i * 2.15));
  }
  const smd: Shape[] = [-18, -14, -10, 4, 8, 28].map((dx) => s(dx, 1.8, 0.6, 1.0, 'copper', 0.8, 7.6));
  return [
    s(0, L, 0.8, W, 'pcb'),
    s(-L / 2 + 14, 11, 1.0, 11, 'package', 0.8),
    s(-4, 15, 1.2, 13, 'package', 0.8),
    s(16, 15, 1.2, 13, 'package', 0.8),
    ...fingers,
    ...smd,
    s(L / 2 - 1, 5.4, 1.2, 5.4, 'steel', 0.8),
    s(L / 2 - 1, 2.2, 0.6, 2.2, 'slot', 2.0),
  ];
}

/** 3.5″ drive (101.6 × 26.1 × 147) in a carrier whose bezel is the front face at `front`. */
export function drive35(front: V3, carrierW = 104, carrierH = 30): Shape[] {
  const [x, y, z] = front;
  const h = Math.min(26.1, carrierH - 0.4); // a tightly stacked 3U / 2U-12 cage leaves less room
  return [
    box([x, y, z - 2], [carrierW, carrierH, 4], 'plastic'),
    box([x, y, z - 2 - 147 / 2 - 4], [101.6, h, 147], 'metal'),
    box([x, y + carrierH * 0.18, z - 0.1], [carrierW * 0.7, carrierH * 0.3, 0.4], 'slot'),
    // Metallic release latch handle accent on the caddy front.
    box([x - carrierW * 0.38, y, z + 0.1], [Math.min(10, carrierW * 0.1), carrierH * 0.72, 0.4], 'steel'),
    box([x, y - h / 2 + 3, z - 2 - 147 / 2 - 4], [102, 1, 140], 'label'),
  ];
}

/** 2.5″ drive (70 × 15 × 100) in a carrier, front face at `front`. */
export function drive25(front: V3, carrierW = 74, carrierH = 17): Shape[] {
  const [x, y, z] = front;
  return [
    box([x, y, z - 1.5], [carrierW, carrierH, 3], 'plastic'),
    box([x, y, z - 3 - 50], [70, 15, 100], 'metal'),
    box([x - carrierW * 0.15, y, z - 0.1], [carrierW * 0.55, carrierH * 0.4, 0.4], 'slot'),
    box([x + carrierW * 0.36, y, z + 0.1], [Math.min(8, carrierW * 0.12), carrierH * 0.68, 0.4], 'steel'),
  ];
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
type CardSpec = Pick<GpuProfile, 'shroud' | 'fans' | 'lengthMm' | 'slots' | 'colourway'> & Partial<Pick<GpuProfile, 'brand' | 'model' | 'vram' | 'font' | 'lowProfile'>>;

export function gpuCard(g: CardSpec, slot: [number, number], bracketZ: number): Shape[] {
  if (g.shroud === 'founders-passthrough') return foundersCard(g, slot, bracketZ);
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
  const fanAt = (z: number, r: number, y = bottom, depth = 2) => fanY([x, y, z], r, y < sy ? -1 : 1, depth > 2 ? 9 : 7);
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
      // Visible bare copper heatpipe runs along the top fin edge.
      out.push(cyl([sx + height - 2.4, sy - T * 0.25, zc], 2.2, L * 0.78, 'copper', 'z'));
      out.push(cyl([sx + height - 2.4, sy - T * 0.62, zc], 2.2, L * 0.78, 'copper', 'z'));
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

/** Axial fan facing ±y: `blades` swept blades round a hub, a tip hoop, centre cap. */
function fanY(c: V3, r: number, side: 1 | -1, blades = 7): Shape[] {
  const [x, y, z] = c;
  const hub = r * 0.32;
  const len = r - hub - 1;
  const out: Shape[] = [cyl([x, y, z], hub, 3, 'fan', 'y'), cyl([x, y + side * 1.6, z], hub * 0.82, 0.6, 'anodized', 'y')];
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2;
    const m = hub + len / 2;
    // Each blade is a flat paddle, skewed off the radius so the set reads as swept.
    out.push({ t: 'box', p: [x + Math.cos(a) * m, y, z + Math.sin(a) * m], s: [len, 1.2, r * 0.42], m: 'fan', ry: -a + 0.5 });
  }
  // The hoop joining the blade tips: short segments round the rim.
  const seg = 24;
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    out.push({ t: 'box', p: [x + Math.cos(a) * (r - 1), y, z + Math.sin(a) * (r - 1)], s: [2, 2.4, ((2 * Math.PI * r) / seg) * 1.05], m: 'fan', ry: -a });
  }
  return out;
}

/**
 * NVIDIA Founders Edition flow-through card (40 series, RTX 4070 SUPER as published: 244 × 112 mm,
 * two slots, two 90 mm fans in push-pull). Oriented like `gpuCard`: PCB flat at the slot's y,
 * standing out along +x, running along +z from the bracket; the fan face looks -y, the backplate
 * +y. The PCB stops just past the middle; the far half is a fin stack the air passes straight
 * through, its second fan on the backplate side. A metal frame wraps both faces and the ends,
 * leaving the fins open on the top and bottom edges. The 16-pin connector sits recessed in the
 * top edge where the PCB ends. Bracket: three DisplayPort, one HDMI, four vents.
 */
export function foundersCard(g: CardSpec, slot: [number, number], bracketZ: number): Shape[] {
  const [sx, sy] = slot;
  const H = 112;
  const bracketH = H + 8;
  const L = g.lengthMm;
  const T = g.slots * SLOT_MM - 4; // cooler depth below the PCB
  const x = sx + H / 2;
  const z0 = bracketZ + 4;
  const pcbLen = L * 0.56;
  const split = z0 + pcbLen; // where the PCB ends and the flow-through fin stack begins
  const { shroud, backplate } = g.colourway;
  const fins: Mat = shroud === 'anodized' ? 'metalDark' : 'metal';
  const front = sy - T; // the fan face
  const back = sy + 3.6; // outer face of the backplate
  const frontFan = z0 + L * 0.27;
  const backFan = z0 + L * 0.77;
  const R = 45;
  const rail = 7; // frame rail width along the top and bottom edges of each face
  const out: Shape[] = [
    // PCB (bracket half) with the GPU die and its memory under the cold plate, edge connector.
    box([x, sy + 0.8, z0 + pcbLen / 2], [H - 4, 1.6, pcbLen], 'pcb'),
    box([sx + 2, sy - 1, z0 + 45], [4, 2, 85], 'gold'),
    box([sx + 54, sy - 2.6, z0 + 62], [42, 3, 42], 'copper'), // vapour-chamber cold plate
    // Backplate, bracket half: one plate; far half: rails round the back fan.
    rbox([x, sy + 2.6, z0 + pcbLen / 2], [H, 2, pcbLen], backplate, 0.8),
    rbox([sx + rail / 2, sy + 2.6, (split + z0 + L) / 2], [rail, 2, L - pcbLen], backplate, 0.8),
    rbox([sx + H - rail / 2, sy + 2.6, (split + z0 + L) / 2], [rail, 2, L - pcbLen], backplate, 0.8),
    // Front plate, bracket half: rails along both edges and bars either side of the fan opening.
    rbox([sx + rail / 2, front + 1.5, z0 + pcbLen / 2], [rail, 3, pcbLen], shroud, 1),
    rbox([sx + H - rail / 2, front + 1.5, z0 + pcbLen / 2], [rail, 3, pcbLen], shroud, 1),
    rbox([x, front + 1.5, (z0 + frontFan - R) / 2], [H, 3, frontFan - R - z0], shroud, 1),
    rbox([x, front + 1.5, (frontFan + R + split) / 2], [H, 3, split - frontFan - R], shroud, 1),
    // Far half of the front face: rails only, the fins show between them.
    rbox([sx + rail / 2, front + 1.5, (split + z0 + L) / 2], [rail, 3, L - pcbLen], shroud, 1),
    rbox([sx + H - rail / 2, front + 1.5, (split + z0 + L) / 2], [rail, 3, L - pcbLen], shroud, 1),
    // Edge walls of the bracket half (top edge faces the side window), and the far end cap.
    rbox([sx + H - 1.2, sy - T / 2, z0 + pcbLen / 2 - 6], [2.4, T, pcbLen - 12], shroud, 0.8),
    rbox([sx + 1.6, sy - T / 2 - 2, z0 + pcbLen / 2], [3.2, T - 4, pcbLen], shroud, 0.8),
    rbox([x, sy - T / 2 + 2, z0 + L - 2.5], [H, T + 6, 5], shroud, 1.2),
    // Dark interior behind the front fan opening.
    box([x, front + 4, frontFan], [H - 2 * rail, 1, 2 * R], 'slot'),
    // Bracket, tinted.
    box([sx + bracketH / 2, sy - T / 2, bracketZ + 0.8], [bracketH, T + 8, 1.6], 'metalDark'),
  ];
  // Fin stack of the flow-through half: plates across the card, air passes along y.
  for (let z = split + 2; z < z0 + L - 6; z += 2.1) out.push(box([x, sy - T / 2 + 1, z], [H - 6, T - 2, 0.45], fins));
  // Fins under the front fan (on the cold plate), visible through its opening.
  for (let z = frontFan - R + 4; z < frontFan + R - 2; z += 2.4) out.push(box([x, sy - T / 2 - 3, z], [H - 2 * rail - 4, T - 10, 0.4], fins));
  // Heat pipes from the cold plate out into the fin stack.
  for (const [dx, dy] of [[-30, -8], [-10, -12], [10, -8], [30, -12]] as const) out.push(cyl([x + dx, sy + dy, (z0 + 62 + z0 + L - 8) / 2], 3, z0 + L - 8 - (z0 + 62), 'copper', 'z'));
  out.push(...fanY([x, front + 1.2, frontFan], R, -1), ...fanY([x, back - 1.6, backFan], R, 1));
  // 16-pin 12V-2x6 connector, recessed into the top edge where the PCB ends.
  const pz = split - 9;
  out.push(rbox([sx + H - 6, sy - 6, pz], [10, 8, 21], 'plastic', 0.6), box([sx + H - 0.6, sy - 6, pz], [0.1, 7, 19.5], 'slot'));
  for (let i = 0; i < 8; i++) for (const dy of [-1.9, 1.9]) out.push(box([sx + H - 0.5, sy - 6 + dy, pz - 8.4 + i * 2.4], [0.1, 1.6, 1.6], 'plastic'));
  // Bracket ports (component side, just under the PCB): HDMI nearest the board, then three DP.
  const portY = sy - 1.6 - 3.5;
  const ports: [number, number, number][] = [[sx + 14, 14, 5.5], [sx + 36, 16, 6.4], [sx + 58, 16, 6.4], [sx + 80, 16, 6.4]];
  for (const [px, w, h] of ports) out.push(box([px, portY, bracketZ + 4], [w + 2, h + 1.6, 8], 'steel'), box([px, portY, bracketZ - 0.05], [w, h, 0.1], 'slot'));
  // Four large vents in the second slot row.
  for (let i = 0; i < 4; i++) out.push(rbox([sx + 18 + i * 24, sy - T + 8, bracketZ - 0.05], [20, 11, 0.1], 'slot', 0.04));
  // Lettering: unlit "GeForce RTX" on the top side edge (matching the real Founders Edition
  // card); full model and VRAM stay on the backplate and in the Inspector drawer/spec header.
  if (g.font && g.model) {
    out.push(lettering([sx + H + 0.05, sy - T / 2, z0 + pcbLen * 0.45], pcbLen * 0.72, T * 0.46, 'GeForce RTX', T * 0.2, { font: g.font, face: '+x', m: ink(shroud) }));
    out.push(lettering([x, sy + 3.62, z0 + pcbLen * 0.5], 70, 16, `RTX ${g.model}`, 6.4, { font: g.font, rot: 90, sub: g.vram, m: ink(backplate) }));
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
    box([x + 4, y, z], [6, 56, 56], 'copper'),
    cyl([x + 20, y, z], 30, 26, 'chassis', 'x'),
    cyl([x + 33.2, y, z], 24, 0.6, 'metalDark', 'x'),
    // Metallic tube compression fittings on the pump block.
    cyl([x + 22, y + 26, z - 12], 6.2, 6, 'steel', 'y'),
    cyl([x + 22, y + 26, z + 12], 6.2, 6, 'steel', 'y'),
    ...hose(-12),
    ...hose(12),
    rbox([rx, ry, radiatorZ], [120, 27, radiatorLen], 'metalDark', 1.2),
    ...times(14, (i) => [box([rx, ry, radiatorZ - radiatorLen / 2 + 16 + i * ((radiatorLen - 32) / 13)], [112, 23, 0.8], 'metal')]),
    ...times(Math.floor(radiatorLen / 140), (i) => fanY([rx, ry - 20, radiatorZ - radiatorLen / 2 + 70 + i * 140], 56, -1, 9)),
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
