import type { Archetype } from '@/lib/types';

/** Box spec in device-local coordinates (device center at origin, front face at +z). */
export type Box = { p: [number, number, number]; s: [number, number, number] };
export type LedRole = 'power' | 'status' | 'link' | 'drive' | 'port';
export type Led = { p: [number, number, number]; role: LedRole };

export type Detail = { vents: Box[]; slots: Box[]; sleds: Box[]; leds: Led[]; bezel: Box | null; ears: Box[] };

const LED = 0.05;

function grid(cols: number, rows: number, x0: number, x1: number, y0: number, y1: number, z: number, w: number, h: number, d = 0.02): Box[] {
  const out: Box[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const x = cols === 1 ? (x0 + x1) / 2 : x0 + ((x1 - x0) * c) / (cols - 1);
      const y = rows === 1 ? (y0 + y1) / 2 : y0 + ((y1 - y0) * r) / (rows - 1);
      out.push({ p: [x, y, z], s: [w, h, d] });
    }
  return out;
}

/** Procedural low-poly front details per archetype. Pure, so it can be unit-tested and memoized. */
export function detailFor(a: Archetype, size: [number, number, number], narrow: boolean, ports = 0): Detail {
  const [W, H, D] = size;
  const fz = D / 2 + 0.012;
  const empty: Detail = { vents: [], slots: [], sleds: [], leds: [], bezel: null, ears: [] };

  if (a === 'rack1u' || a === 'rack2u' || a === 'rack4u' || a === 'switch') {
    const earW = narrow ? 0.12 : 0.22;
    const ears: Box[] = [
      { p: [-W / 2 - earW / 2, 0, D / 2 - 0.03], s: [earW, H, 0.06] },
      { p: [W / 2 + earW / 2, 0, D / 2 - 0.03], s: [earW, H, 0.06] },
    ];
    const bezel: Box = { p: [0, 0, D / 2 + 0.02], s: [W * 0.985, H * 0.86, 0.04] };
    const bz = D / 2 + 0.045;
    const leds: Led[] = [
      { p: [-W / 2 + 0.14, H * 0.22, bz], role: 'power' },
      { p: [-W / 2 + 0.14, -H * 0.18, bz], role: 'status' },
      { p: [-W / 2 + 0.28, H * 0.22, bz], role: 'link' },
    ];
    if (a === 'switch') {
      const cols = narrow ? 8 : 12;
      const rows = narrow ? 1 : 2;
      const x0 = -W * 0.28;
      const x1 = W * 0.36;
      const slots = grid(cols, rows, x0, x1, rows === 1 ? -H * 0.05 : -H * 0.2, H * 0.2, bz, (x1 - x0) / cols * 0.72, H * 0.26, 0.03);
      const portLeds: Led[] = slots.slice(0, Math.min(ports, slots.length)).map((s) => ({ p: [s.p[0] - s.s[0] * 0.32, s.p[1] + s.s[1] * 0.62, bz], role: 'port' }));
      return { ...empty, ears, bezel, slots, leds: [...leds, ...portLeds], vents: grid(6, 1, W * 0.4, W * 0.46, 0, 0, bz, 0.025, H * 0.5) };
    }
    const units = Math.round(H / 0.4445);
    const bayRows = units === 1 ? 1 : units === 2 ? 2 : 3;
    const bayCols = narrow ? 2 : 4;
    const bx0 = -W / 2 + (narrow ? 0.45 : 0.75);
    const bayW = narrow ? 0.42 : 0.62;
    const bayGap = 0.06;
    const bayH = (H * 0.78) / bayRows - 0.05;
    const sleds: Box[] = [];
    const driveLeds: Led[] = [];
    for (let r = 0; r < bayRows; r++)
      for (let c = 0; c < bayCols; c++) {
        const x = bx0 + c * (bayW + bayGap) + bayW / 2;
        const y = -H * 0.39 + (r + 0.5) * (bayH + 0.05);
        sleds.push({ p: [x, y, bz], s: [bayW, bayH, 0.03] });
        driveLeds.push({ p: [x + bayW / 2 - 0.07, y + bayH / 2 - 0.06, bz + 0.02], role: 'drive' });
      }
    const vx0 = bx0 + bayCols * (bayW + bayGap) + 0.25;
    const vx1 = W / 2 - 0.25;
    const ventCols = Math.max(4, Math.floor((vx1 - vx0) / 0.09));
    const vents = grid(ventCols, 1, vx0, vx1, 0, 0, bz, 0.03, H * 0.6);
    return { ...empty, ears, bezel, sleds, leds: [...leds, ...driveLeds], vents };
  }

  if (a === 'minipc') {
    return {
      ...empty,
      vents: [...grid(10, 1, W * 0.05, W * 0.42, 0, 0, fz, 0.06, H * 0.42), ...grid(9, 4, -W * 0.38, W * 0.38, 0, 0, 0, 0.12, 0.012).map((b, i) => ({ p: [b.p[0], H / 2 + 0.006, -D * 0.3 + (Math.floor(i / 9) * D * 0.18)] as [number, number, number], s: [0.12, 0.012, 0.03] as [number, number, number] }))],
      slots: [{ p: [-W * 0.25, 0, fz], s: [0.09, 0.06, 0.02] }, { p: [-W * 0.16, 0, fz], s: [0.09, 0.06, 0.02] }],
      leds: [{ p: [-W * 0.4, 0, fz + 0.01], role: 'power' }, { p: [-W * 0.34, 0, fz + 0.01], role: 'link' }],
    };
  }

  if (a === 'sbc') {
    return {
      ...empty,
      vents: grid(6, 3, -W * 0.3, W * 0.3, 0, 0, 0, 0.08, 0.01).map((b, i) => ({ p: [b.p[0], H / 2 + 0.005, -D * 0.25 + Math.floor(i / 6) * D * 0.18] as [number, number, number], s: [0.08, 0.01, 0.025] as [number, number, number] })),
      slots: [
        { p: [-W * 0.3, -H * 0.05, fz], s: [0.15, 0.16, 0.02] },
        { p: [-W * 0.05, -H * 0.05, fz], s: [0.15, 0.16, 0.02] },
        { p: [W * 0.26, -H * 0.02, fz], s: [0.17, 0.14, 0.02] },
      ],
      leds: [{ p: [W * 0.42, H * 0.25, fz + 0.005], role: 'power' }, { p: [W * 0.42, H * 0.02, fz + 0.005], role: 'link' }],
    };
  }

  if (a === 'nas') {
    const bayW = W * 0.18;
    const sleds = grid(4, 1, -W * 0.27, W * 0.33, -H * 0.06, -H * 0.06, fz, bayW, H * 0.7, 0.03);
    return {
      ...empty,
      bezel: { p: [0, 0, D / 2 + 0.01], s: [W * 0.96, H * 0.94, 0.02] },
      sleds,
      leds: [
        { p: [-W * 0.42, H * 0.3, fz + 0.02], role: 'power' },
        { p: [-W * 0.42, H * 0.18, fz + 0.02], role: 'status' },
        { p: [-W * 0.42, H * 0.06, fz + 0.02], role: 'link' },
        ...sleds.map((s) => ({ p: [s.p[0], H * 0.36, fz + 0.02] as [number, number, number], role: 'drive' as const })),
      ],
      vents: grid(4, 1, -W * 0.27, W * 0.33, -H * 0.06, -H * 0.06, fz + 0.02, bayW * 0.7, 0.012),
    };
  }

  // tower
  return {
    ...empty,
    bezel: { p: [0, 0, D / 2 + 0.015], s: [W * 0.92, H * 0.96, 0.03] },
    vents: grid(5, 14, -W * 0.3, W * 0.3, -H * 0.42, -H * 0.02, fz + 0.02, 0.18, 0.03),
    slots: [{ p: [0, H * 0.36, fz + 0.02], s: [W * 0.6, 0.12, 0.02] }],
    leds: [{ p: [-W * 0.3, H * 0.44, fz + 0.03], role: 'power' }, { p: [-W * 0.2, H * 0.44, fz + 0.03], role: 'link' }],
  };
}

export const LED_SIZE = LED;
