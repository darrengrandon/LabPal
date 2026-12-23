/**
 * Geometry for the 3D Inspector as plain data: assemblies are lists of primitive shapes tagged
 * with a part id (pickable) or null (structure), and a material key. Units are millimetres.
 * The renderer instances shapes per part + material + primitive; nothing here touches three.js.
 */

export type V3 = [number, number, number];

/** Material key → CSS token (globals.css) holding its colour. */
export const MAT_TOKENS = {
  pcb: 'scene-hw-pcb',
  board: 'scene-hw-board',
  silk: 'scene-hw-silk',
  gold: 'scene-hw-gold',
  package: 'scene-hw-package',
  metal: 'scene-hw-metal',
  metalDark: 'scene-hw-metal-dark',
  plastic: 'scene-hw-plastic',
  plasticLight: 'scene-hw-plastic-light',
  usb3: 'scene-hw-usb3',
  chassis: 'scene-hw-chassis',
  chassisLight: 'scene-hw-chassis-light',
  slot: 'scene-hw-slot',
  fan: 'scene-hw-fan',
  label: 'scene-hw-label',
  cable: 'scene-hw-cable',
} as const;
export type Mat = keyof typeof MAT_TOKENS;

export type Shape =
  | { t: 'box'; p: V3; s: V3; m: Mat }
  /** Cylinder of radius r and length h along `axis` (default y). */
  | { t: 'cyl'; p: V3; r: number; h: number; m: Mat; axis?: 'x' | 'y' | 'z' }
  /** Flat printed text (silkscreen, labels) lying on a horizontal surface; w × d is its area. */
  | { t: 'text'; p: V3; w: number; d: number; text: string; size: number; m: Mat; rot?: 0 | 90 };

export type AssemblyPart = { id: string | null; shapes: Shape[] };

/** Drive form factors a slot takes. */
export type DriveForm = 'm2' | '25' | '35' | 'sd';

/**
 * A place a drive goes. `entry` indexes `parts`: that entry holds the drive's shapes and becomes
 * the drive's own part when a reported drive is fitted; `blank` replaces it when the host reports
 * its drives and this slot is empty. `led` is the slot's activity LED, if any.
 */
export type DriveSlot = { form: DriveForm; entry: number; blank: Shape[]; led?: V3 };

/**
 * A slot that only exists when used, e.g. an NVMe base under a Pi. Slots sharing `carrier` share
 * one carrier (drawn once, as structure). `lift` raises everything else (the board sits on it).
 */
export type OptionalSlot = { form: DriveForm; shapes: Shape[]; carrier: string; lift?: number };

export type AssemblyModel = {
  parts: AssemblyPart[];
  slots?: DriveSlot[];
  optional?: { slots: OptionalSlot[]; carriers: Record<string, Shape[]> };
  /** Status LEDs drawn unlit: position and which part's state they show. */
  leds: { p: V3; part: string; role: 'power' | 'activity' | 'link' | 'status' }[];
  /** Direction from the model towards the default camera; defaults to a front-right three-quarter view. */
  view?: V3;
};

export type Bounds = { min: V3; max: V3 };

export function shapeBounds(s: Shape): Bounds {
  if (s.t === 'text') {
    const [w, d] = s.rot === 90 ? [s.d, s.w] : [s.w, s.d];
    return { min: [s.p[0] - w / 2, s.p[1], s.p[2] - d / 2], max: [s.p[0] + w / 2, s.p[1] + 0.01, s.p[2] + d / 2] };
  }
  if (s.t === 'box') {
    const [x, y, z] = s.p;
    const [w, h, d] = s.s;
    return { min: [x - w / 2, y - h / 2, z - d / 2], max: [x + w / 2, y + h / 2, z + d / 2] };
  }
  const half: V3 = s.axis === 'x' ? [s.h / 2, s.r, s.r] : s.axis === 'z' ? [s.r, s.r, s.h / 2] : [s.r, s.h / 2, s.r];
  return { min: [s.p[0] - half[0], s.p[1] - half[1], s.p[2] - half[2]], max: [s.p[0] + half[0], s.p[1] + half[1], s.p[2] + half[2]] };
}

export function unionBounds(list: Bounds[]): Bounds {
  const min: V3 = [Infinity, Infinity, Infinity];
  const max: V3 = [-Infinity, -Infinity, -Infinity];
  for (const b of list)
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i]!, b.min[i]!);
      max[i] = Math.max(max[i]!, b.max[i]!);
    }
  return { min, max };
}

export const boundsOf = (shapes: Shape[]) => unionBounds(shapes.map(shapeBounds));

/** Bounds per part id (parts may be split across several entries, e.g. two USB stacks). */
export function partBounds(model: AssemblyModel): Map<string, Bounds> {
  const acc = new Map<string, Bounds[]>();
  for (const p of model.parts) {
    if (!p.id || !p.shapes.length) continue;
    const list = acc.get(p.id) ?? [];
    list.push(boundsOf(p.shapes));
    acc.set(p.id, list);
  }
  return new Map([...acc].map(([id, b]) => [id, unionBounds(b)]));
}

export const modelBounds = (model: AssemblyModel) => boundsOf(model.parts.flatMap((p) => p.shapes));

/** Small builder so assemblies read as a parts list rather than array plumbing. */
export class Builder {
  parts: AssemblyPart[] = [];
  leds: AssemblyModel['leds'] = [];
  part(id: string | null, ...shapes: (Shape | Shape[])[]) {
    this.parts.push({ id, shapes: shapes.flat() });
    return this;
  }
  led(p: V3, part: string, role: AssemblyModel['leds'][number]['role']) {
    this.leds.push({ p, part, role });
    return this;
  }
  slots: DriveSlot[] = [];
  optional: OptionalSlot[] = [];
  carriers: Record<string, Shape[]> = {};
  /** A drive bay / socket: its shapes are part `id` until a reported drive is fitted into it. */
  slot(form: DriveForm, id: string, shapes: Shape[], blank: Shape[] = [], led?: V3) {
    this.slots.push({ form, entry: this.parts.length, blank, ...(led ? { led } : {}) });
    this.parts.push({ id, shapes });
    if (led) this.led(led, id, 'activity');
    return this;
  }
  /** A slot drawn only when a drive needs it, on a carrier drawn once (see `OptionalSlot`). */
  optionalSlot(form: DriveForm, shapes: Shape[], carrier: string, carrierShapes: Shape[], lift?: number) {
    this.optional.push({ form, shapes, carrier, ...(lift ? { lift } : {}) });
    this.carriers[carrier] ??= carrierShapes;
    return this;
  }
  view?: V3;
  /** Look in from this direction by default (e.g. through an open side panel). */
  viewFrom(v: V3) {
    this.view = v;
    return this;
  }
  build(): AssemblyModel {
    return {
      parts: this.parts,
      leds: this.leds,
      ...(this.view ? { view: this.view } : {}),
      ...(this.slots.length ? { slots: this.slots } : {}),
      ...(this.optional.length ? { optional: { slots: this.optional, carriers: this.carriers } } : {}),
    };
  }
}

export const box = (p: V3, s: V3, m: Mat): Shape => ({ t: 'box', p, s, m });
export const text = (p: V3, w: number, d: number, value: string, size: number, m: Mat = 'silk', rot: 0 | 90 = 0): Shape => ({ t: 'text', p, w, d, text: value, size, m, rot });
export const cyl = (p: V3, r: number, h: number, m: Mat, axis: 'x' | 'y' | 'z' = 'y'): Shape => ({ t: 'cyl', p, r, h, m, axis });

/** Repeat a shape on a grid: n along x with pitch dx, rows along z with pitch dz. */
export function grid(make: (x: number, z: number, i: number, j: number) => Shape, nx: number, dx: number, nz = 1, dz = 0): Shape[] {
  const out: Shape[] = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) out.push(make(i * dx, j * dz, i, j));
  return out;
}

/** The same shape moved up by dy. */
export const raised = (s: Shape, dy: number): Shape => ({ ...s, p: [s.p[0], s.p[1] + dy, s.p[2]] });
