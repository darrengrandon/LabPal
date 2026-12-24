import { box, cyl, lettering, modelBounds, rbox, type AssemblyModel, type Bounds, type Mat, type Shape, type V3 } from './shapes';
import { shelfLabel, shelfPartId, type Peripheral } from './peripherals';

/**
 * The external-peripheral dock: a matte shelf beside the chassis holding every reported external
 * device at its real size, each tied back to the case by a hairline link. Pure geometry
 * (millimetres, y up). Nothing is drawn for a host that reports no peripherals.
 *
 * Each device is built in its own frame: its connector end at x = 0, its body running along +x,
 * standing on y = 0 and centred on z. The shelf stands on the side of the case that appears to
 * the right of the default camera, so it is never hidden behind or in front of the case.
 */

type Item = { shapes: Shape[]; size: V3 };

const plug = (h: number, m: Mat = 'steel'): Shape[] => [box([-4, h, 0], [8, 4.5, 12], m), box([-7.9, h, 0], [0.2, 2.4, 9], 'slot')];
const usbC = (h: number): Shape[] => [box([0.05, h, 0], [0.1, 2.6, 8.4], 'slot')];
const face = (L: number, H: number, D: number, text: string, sub?: string): Shape => lettering([L / 2, H + 0.02, 0], L * 0.78, D * 0.5, text, Math.min(D * 0.17, 5.5), { font: 'mono', ...(sub ? { sub } : {}) });

/** Device geometry per kind, at published sizes for the common product of that kind. */
export function deviceShapes(p: Peripheral): Item {
  const label = shelfLabel(p);
  switch (p.kind) {
    case 'accelerator': {
      // USB accelerator stick: light housing, finned aluminium top, USB-C at the end.
      const [L, H, D] = [65, 8, 30];
      const fins = Array.from({ length: 7 }, (_, i) => box([14 + i * 6.6, H + 0.6, -3], [2.2, 1.2, D - 14], 'metal'));
      return { size: [L, H + 1.2, D], shapes: [rbox([L / 2, H * 0.3, 0], [L, H * 0.6, D], 'plasticLight', 2), rbox([L / 2, H * 0.8, 0], [L - 2, H * 0.4, D - 2], 'metal', 1.2), ...fins, ...usbC(H * 0.35), lettering([L / 2, H + 0.05, D / 2 - 3.6], L * 0.8, 4.2, label, 2.4, { font: 'mono', m: 'plastic' })] };
    }
    case 'zigbee':
    case 'zwave': {
      // Radio coordinator stick: dark housing, USB-A plug; Zigbee sticks carry an upright antenna.
      const [L, H, D] = p.kind === 'zigbee' ? [58, 10, 24] : [42, 9, 24];
      const antenna: Shape[] = p.kind === 'zigbee' ? [cyl([L - 6, H + 2.5, 0], 3.6, 5, 'gold'), cyl([L - 6, H + 5 + 50, 0], 4.2, 100, 'plastic'), cyl([L - 6, H + 105.5, 0], 3.2, 1, 'plastic')] : [];
      return { size: [L, p.kind === 'zigbee' ? H + 106 : H, D], shapes: [rbox([L / 2, H / 2, 0], [L, H, D], 'plastic', 3), ...plug(H / 2), ...antenna, face(L - (p.kind === 'zigbee' ? 14 : 0), H, D, label)] };
    }
    case 'sdr': {
      const [L, H, D] = [70, 12, 25];
      return { size: [L + 9, H, D], shapes: [rbox([L / 2, H / 2, 0], [L, H, D], 'metalDark', 2.5), ...plug(H / 2), cyl([L + 4, H / 2, 0], 3.2, 9, 'gold', 'x'), face(L, H, D, label)] };
    }
    case 'ups': {
      // Desk UPS: tall body, the front (+z) carries the panel and the lettering.
      const [L, H, D] = [300, 190, 100];
      const vents = Array.from({ length: 9 }, (_, i) => box([L * 0.25 + i * 18, H + 0.05, 0], [9, 0.1, D * 0.7], 'slot'));
      return {
        size: [L, H, D],
        shapes: [
          rbox([L / 2, H / 2, 0], [L, H, D], 'plastic', 6),
          box([L * 0.76, H * 0.72, D / 2 + 0.4], [L * 0.34, H * 0.38, 0.8], 'anodized'),
          box([L * 0.76, H * 0.78, D / 2 + 0.85], [L * 0.2, H * 0.1, 0.1], 'slot'),
          cyl([L * 0.76, H * 0.6, D / 2 + 0.9], 4.5, 1.2, 'steel', 'z'),
          ...vents,
          box([0.05, H * 0.2, 0], [0.1, 9, 11], 'slot'),
          lettering([L * 0.32, H * 0.72, D / 2 + 0.05], L * 0.44, H * 0.16, label, H * 0.05, { font: 'mono', face: '+z' }),
        ],
      };
    }
    case 'security-key': {
      // Key fob: thin body, gold touch disc, the USB tongue at the end.
      const [L, H, D] = [45, 3.3, 18];
      return { size: [L, H, D], shapes: [rbox([L / 2, H / 2, 0], [L, H, D], 'plastic', 1.2), box([-3, H * 0.4, 0], [6, 1.8, 12], 'gold'), cyl([L - 12, H + 0.1, 0], 4.2, 0.25, 'gold'), cyl([L - 3.5, H / 2 + 0.02, 0], 1.8, H, 'slot')] };
    }
    case 'dock': {
      const [L, H, D] = [190, 25, 80];
      const ports = Array.from({ length: 6 }, (_, i) => box([30 + i * 24, H / 2, D / 2 + 0.05], [i < 2 ? 12 : 8.4, i < 2 ? 4.5 : 2.6, 0.1], 'slot'));
      return { size: [L, H, D], shapes: [rbox([L / 2, H / 2, 0], [L, H, D], 'metalDark', 4), ...ports, ...usbC(H / 2), face(L, H, D, label)] };
    }
    case 'egpu': {
      // eGPU enclosure: a ventilated box standing on the shelf.
      const [L, H, D] = [340, 180, 160];
      const vents: Shape[] = [];
      for (let r = 0; r < 6; r++) for (let c = 0; c < 14; c++) vents.push(box([L * 0.2 + c * 16, H * 0.25 + r * 18, D / 2 + 0.05], [9, 9, 0.1], 'slot'));
      return { size: [L, H, D], shapes: [rbox([L / 2, H / 2, 0], [L, H, D], 'anodized', 6), ...vents, ...usbC(H * 0.3), lettering([L / 2, H + 0.02, 0], L * 0.6, D * 0.3, label, D * 0.06, { font: 'mono' })] };
    }
    case 'storage': {
      if (p.form === 'stick') {
        const [L, H, D] = [40, 5, 14];
        return { size: [L, H, D], shapes: [rbox([L / 2, H / 2, 0], [L, H, D], 'metal', 1), ...plug(H / 2)] };
      }
      if (p.form === 'nvme') {
        // Aluminium NVMe enclosure: ribbed lid, USB-C at the end, activity window.
        const [L, H, D] = [100, 10, 32];
        const ribs = Array.from({ length: 10 }, (_, i) => box([20 + i * 7, H + 0.25, 0], [3.2, 0.5, D - 6], 'metalDark'));
        return { size: [L, H + 0.5, D], shapes: [rbox([L / 2, H / 2, 0], [L, H, D], 'metal', 3), ...ribs, ...usbC(H / 2), box([L - 6, H / 2, D / 2 + 0.05], [3, 1.4, 0.1], 'slot'), lettering([L / 2, H + 0.55, -D / 2 + 3.8], L * 0.7, 4.6, label, 2.6, { font: 'mono', m: 'plastic' })] };
      }
      const [L, H, D] = [115, 15, 80];
      return { size: [L, H, D], shapes: [rbox([L / 2, H / 2, 0], [L, H, D], 'plastic', 5), ...usbC(H / 2), face(L, H, D, label)] };
    }
    case 'serial': {
      const [L, H, D] = [50, 9, 18];
      return { size: [L + 14, H, D], shapes: [rbox([L / 2, H / 2, 0], [L, H, D], 'plastic', 2.5), ...plug(H / 2), cyl([L + 7, H / 2, 0], 2.2, 14, 'cable', 'x'), face(L, H, D, label)] };
    }
    case 'bluetooth': {
      const [L, H, D] = [44, 12, 44];
      return { size: [L, H, D], shapes: [rbox([L / 2, H / 2, 0], [L, H, D], 'plastic', 8), face(L, H, D, label)] };
    }
    default: {
      const [L, H, D] = [50, 10, 20];
      return { size: [L, H, D], shapes: [rbox([L / 2, H / 2, 0], [L, H, D], 'plastic', 2.5), ...plug(H / 2), face(L, H, D, label)] };
    }
  }
}

const move = (s: Shape, d: V3): Shape => ({ ...s, p: [s.p[0] + d[0], s.p[1] + d[1], s.p[2] + d[2]] });

/** Quarter turns about y: the dock is laid out on local +x, then turned to its side of the case. */
type Turn = 0 | 90 | 180 | 270;
const COS: Record<Turn, number> = { 0: 1, 90: 0, 180: -1, 270: 0 };
const SIN: Record<Turn, number> = { 0: 0, 90: 1, 180: 0, 270: -1 };
/** Local → world: x' = x cos + z sin, z' = −x sin + z cos (local +x → world −z at 90°). */
const turnV = (v: V3, t: Turn): V3 => [v[0] * COS[t] + v[2] * SIN[t], v[1], -v[0] * SIN[t] + v[2] * COS[t]];
const back = (t: Turn): Turn => ((360 - t) % 360) as Turn;
function turnBounds(b: Bounds, t: Turn): Bounds {
  const a = turnV(b.min, t);
  const c = turnV(b.max, t);
  return { min: [Math.min(a[0], c[0]), b.min[1], Math.min(a[2], c[2])], max: [Math.max(a[0], c[0]), b.max[1], Math.max(a[2], c[2])] };
}
const TEXT_FACE: Record<Turn, Record<'+x' | '-x' | '+z', '+x' | '-x' | '+z'>> = {
  0: { '+x': '+x', '-x': '-x', '+z': '+z' },
  90: { '+x': '+z', '-x': '+z', '+z': '+x' },
  180: { '+x': '-x', '-x': '+x', '+z': '+z' },
  270: { '+x': '+z', '-x': '+z', '+z': '-x' },
};
function turnShape(s: Shape, t: Turn): Shape {
  if (t === 0) return s;
  const p = turnV(s.p, t);
  const quarter = t === 90 || t === 270;
  if (s.t === 'box') return { ...s, p, s: quarter ? [s.s[2], s.s[1], s.s[0]] : s.s };
  if (s.t === 'cyl') return { ...s, p, ...(quarter && s.axis !== 'y' && s.axis ? { axis: s.axis === 'x' ? 'z' : 'x' } : {}) };
  if (!s.face || s.face === 'up') return { ...s, p, rot: quarter ? (s.rot === 90 ? 0 : 90) : (s.rot ?? 0) };
  return { ...s, p, face: TEXT_FACE[t][s.face] };
}

/**
 * The side of the case that appears to the right of the default camera, as the turn that takes
 * local +x there. The camera's right is (d.z, −d.x) for a view direction d.
 */
export function dockTurn(view: V3 | undefined): Turn {
  const d = view ?? [0.55, 0.75, 1];
  const rx = d[2];
  const rz = -d[0];
  if (Math.abs(rx) >= Math.abs(rz)) return rx >= 0 ? 0 : 180;
  return rz < 0 ? 90 : 270;
}

export type DockLink = { part: string; points: V3[] };
/** `footprints`: the case and the shelf, each grounded by its own contact shadow. */
export type Docked = { model: AssemblyModel; links: DockLink[]; footprints: Bounds[] };

/**
 * The model with its dock: shelf (structure) plus one part per peripheral, and the link
 * polylines from the case to each device's connector. Devices stand in one column, wrapping
 * into more columns when the column would run far past the case's depth along that side.
 */
export function dockAssembly(model: AssemblyModel, peripherals: Peripheral[]): Docked {
  if (!peripherals.length) return { model, links: [], footprints: [] };
  const world = modelBounds(model);
  const turn = dockTurn(model.view);
  // Lay out in the local frame (dock on +x), then turn everything back to the world.
  const b = turnBounds(world, back(turn));
  const size = [0, 1, 2].map((i) => b.max[i]! - b.min[i]!) as V3;
  const R = Math.max(...size);
  const floor = b.min[1];
  const gap = Math.max(14, R * 0.1);
  const pad = Math.max(6, R * 0.025);
  const t = Math.min(8, Math.max(1.6, R * 0.012));
  const items = peripherals.map((p) => ({ p, ...deviceShapes(p) }));
  const between = Math.max(8, R * 0.03);

  // Columns: fill along z up to the case's depth on this side (at least the deepest device).
  const limit = Math.max(size[2], ...items.map((i) => i.size[2]));
  const columns: (typeof items)[] = [[]];
  let depth = 0;
  for (const it of items) {
    const col = columns[columns.length - 1]!;
    if (col.length && depth + between + it.size[2] > limit * 1.05) {
      columns.push([it]);
      depth = it.size[2];
    } else {
      depth += (col.length ? between : 0) + it.size[2];
      col.push(it);
    }
  }

  const parts = [...model.parts];
  const links: DockLink[] = [];
  const zMid = (b.min[2] + b.max[2]) / 2;
  const edge = b.max[0];
  let x = edge + gap + pad;
  let zMin = Infinity;
  let zMax = -Infinity;
  // USB plugs reach 8 mm past a device's connector end; the shelf holds them too.
  const shelfStart = x - pad - 8;
  for (const col of columns) {
    const width = Math.max(...col.map((i) => i.size[0]));
    const total = col.reduce((a, i) => a + i.size[2], 0) + between * (col.length - 1);
    let z = zMid - total / 2;
    for (const it of col) {
      const zc = z + it.size[2] / 2;
      const at: V3 = [x, floor + t, zc];
      const id = shelfPartId(it.p);
      parts.push({ id, shapes: it.shapes.map((s) => turnShape(move(s, at), turn)) });
      // Hairline link: out of the case near the floor, across the gap, into the connector.
      const yLink = floor + Math.min(size[1] * 0.25, Math.max(t + 2, 8));
      const yPlug = floor + t + Math.min(it.size[1], 12) / 2;
      const zCase = Math.min(b.max[2] - pad, Math.max(b.min[2] + pad, zc));
      const xMid = edge + gap * 0.5;
      const local: V3[] = [[edge, yLink, zCase], [xMid, yLink, zCase], [xMid, yPlug, zc], [x - 8.5, yPlug, zc]];
      links.push({ part: id, points: local.map((v) => turnV(v, turn)) });
      zMin = Math.min(zMin, z);
      zMax = Math.max(zMax, z + it.size[2]);
      z += it.size[2] + between;
    }
    x += width + between * 1.5;
  }
  const shelfEnd = x - between * 1.5 + pad;
  const sx = shelfEnd - shelfStart;
  const cx = (shelfStart + shelfEnd) / 2;
  const sz = zMax - zMin + pad * 2;
  const cz = (zMin + zMax) / 2;
  const shelf = rbox([cx, floor + t / 2, cz], [sx, t, sz], 'dock', Math.min(t / 2.2, 3));
  parts.push({ id: null, shapes: [turnShape(shelf, turn)] });
  const shelfB: Bounds = turnBounds({ min: [cx - sx / 2, floor, cz - sz / 2], max: [cx + sx / 2, floor + t, cz + sz / 2] }, turn);
  return { model: { ...model, parts }, links, footprints: [world, shelfB] };
}

const cache = new WeakMap<AssemblyModel, Map<string, Docked>>();

/** `dockAssembly`, cached per model and peripheral set (stable scene identity across polls). */
export function dockedAssembly(model: AssemblyModel, peripherals: Peripheral[] | undefined): Docked {
  if (!peripherals?.length) return { model, links: [], footprints: [] };
  const sig = peripherals.map((p) => `${p.id}:${p.kind}:${p.name}:${p.form ?? ''}:${p.drive ?? ''}`).join('|');
  let byModel = cache.get(model);
  if (!byModel) cache.set(model, (byModel = new Map()));
  const hit = byModel.get(sig);
  if (hit) return hit;
  const docked = dockAssembly(model, peripherals);
  byModel.set(sig, docked);
  return docked;
}
