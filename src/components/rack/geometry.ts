import type { Archetype } from '@/lib/types';

/** Box spec in device-local coordinates (device center at origin, front face at +z). */
export type Box = { p: [number, number, number]; s: [number, number, number] };
export type Foot = { p: [number, number, number]; r: number; h: number };
export type PowerBtn = { p: [number, number, number]; r: number; ringR: number; face: '+z' | '+y' };
export type LedRole = 'power' | 'status' | 'link' | 'drive' | 'port';
export type Led = { p: [number, number, number]; role: LedRole };

export type Detail = {
  vents: Box[];
  ventBacks: Box[];
  slots: Box[];
  collars: Box[];
  accents: Box[];
  sleds: Box[];
  latches: Box[];
  seams: Box[];
  leds: Led[];
  bezel: Box | null;
  ears: Box[];
  feet: Foot[];
  powerBtn: PowerBtn | null;
  bevelRadius: number;
};

const LED = 0.046;

function grid(
  cols: number,
  rows: number,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z: number,
  w: number,
  h: number,
  d = 0.02,
): Box[] {
  const out: Box[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const x = cols === 1 ? (x0 + x1) / 2 : x0 + ((x1 - x0) * c) / (cols - 1);
      const y = rows === 1 ? (y0 + y1) / 2 : y0 + ((y1 - y0) * r) / (rows - 1);
      out.push({ p: [x, y, z], s: [w, h, d] });
    }
  return out;
}

/** Four low-profile rubber feet sitting at y = -H/2 inside the device's outer height. */
function rubberFeet(W: number, H: number, D: number, r: number, h: number): Foot[] {
  const ox = Math.max(0.1, W / 2 - Math.max(r * 2.2, W * 0.14));
  const oz = Math.max(0.1, D / 2 - Math.max(r * 2.2, D * 0.14));
  const y = -H / 2 + h / 2;
  return [
    { p: [-ox, y, -oz], r, h },
    { p: [ox, y, -oz], r, h },
    { p: [-ox, y, oz], r, h },
    { p: [ox, y, oz], r, h },
  ];
}

/** Hairline perimeter seam around a front bezel face at z. */
function bezelSeam(w: number, h: number, z: number, t = 0.012): Box[] {
  return [
    { p: [0, h / 2, z], s: [w, t, 0.012] },
    { p: [0, -h / 2, z], s: [w, t, 0.012] },
    { p: [-w / 2, 0, z], s: [t, h, 0.012] },
    { p: [w / 2, 0, z], s: [t, h, 0.012] },
  ];
}

/** Recessed port: metallic outer collar + dark interior cavity + optional accent tongue (e.g. USB-3). */
function portAt(
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  collarThick: number,
  depth: number,
  accent = false,
): { collar: Box; slot: Box; accent?: Box } {
  const dir = z >= 0 ? 1 : -1;
  return {
    collar: { p: [x, y, z], s: [w + collarThick * 2, h + collarThick * 2, depth] },
    slot: { p: [x, y, z + dir * (depth * 0.35 + 0.004)], s: [w, h, depth * 0.5] },
    ...(accent
      ? { accent: { p: [x, y + h * 0.14, z + dir * (depth * 0.46 + 0.006)], s: [w * 0.82, Math.max(0.012, h * 0.24), 0.014] } }
      : {}),
  };
}

/** Derives a concise, dynamic front-panel silkscreen badge from any host's model or name. */
export function frontBadgeText(model: string, name: string): string {
  const raw = (model || '').trim();
  if (!raw) return name.slice(0, 16);
  const cleaned = raw
    .replace(/\(.*?\)/g, ' ')
    .replace(/\b(model\s+[a-z0-9]+|rev\s+[0-9.]+|processor|custom\s+tower|desktop|micro\s*pc|mini\s*pc|server)\b/gi, ' ')
    .replace(/\b(dell|lenovo|hp|hewlett-packard|supermicro|synology|qnap|ubiquiti|asus|asrock|gigabyte|raspberry\s+pi\s+foundation)\s+/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  const base = cleaned || raw;
  if (base.length <= 16) return base;
  const cut = base.slice(0, 16);
  const sp = cut.lastIndexOf(' ');
  return (sp >= 8 ? cut.slice(0, sp) : cut).trim();
}

/**
 * Procedural front & rear chassis detail per archetype (plus generic fallback).
 * Pure and deterministic so it can be unit-tested and memoized.
 */
export function detailFor(
  a: Archetype | string,
  size: [number, number, number],
  narrow: boolean,
  ports = 0,
): Detail {
  const [W, H, D] = size;
  const fz = D / 2 + 0.012;
  const rz = -D / 2 - 0.008;
  const empty: Detail = {
    vents: [],
    ventBacks: [],
    slots: [],
    collars: [],
    accents: [],
    sleds: [],
    latches: [],
    seams: [],
    leds: [],
    bezel: null,
    ears: [],
    feet: [],
    powerBtn: null,
    bevelRadius: 0.028,
  };

  if (a === 'rack1u' || a === 'rack2u' || a === 'rack4u' || a === 'switch') {
    const earW = narrow ? 0.12 : 0.22;
    const ears: Box[] = [
      { p: [-W / 2 - earW / 2, 0, D / 2 - 0.032], s: [earW, H, 0.064] },
      { p: [W / 2 + earW / 2, 0, D / 2 - 0.032], s: [earW, H, 0.064] },
    ];
    // Screw cutouts on ears.
    const earSlots: Box[] = [-1, 1].flatMap((sx) =>
      [-H * 0.28, H * 0.28].map((y) => ({
        p: [sx * (W / 2 + earW / 2), y, D / 2 + 0.002] as [number, number, number],
        s: [earW * 0.36, Math.min(0.055, H * 0.14), 0.012] as [number, number, number],
      })),
    );
    const bezel: Box = { p: [0, 0, D / 2 + 0.022], s: [W * 0.985, H * 0.88, 0.044] };
    const bz = D / 2 + 0.048;
    const seams: Box[] = [
      ...bezelSeam(W * 0.985, H * 0.88, D / 2 + 0.004, 0.012),
      { p: [0, H / 2 - 0.015, D * 0.35], s: [W * 0.96, 0.01, 0.012] },
    ];
    const leds: Led[] = [
      { p: [-W / 2 + 0.16, H * 0.22, bz], role: 'power' },
      { p: [-W / 2 + 0.16, -H * 0.18, bz], role: 'status' },
      { p: [-W / 2 + 0.3, H * 0.22, bz], role: 'link' },
    ];
    const powerBtn: PowerBtn = {
      p: [-W / 2 - earW * 0.5, 0, D / 2 + 0.005],
      r: Math.min(0.032, earW * 0.24),
      ringR: Math.min(0.048, earW * 0.36),
      face: '+z',
    };

    if (a === 'switch') {
      const cols = narrow ? 8 : 12;
      const rows = narrow ? 1 : 2;
      const x0 = -W * 0.28;
      const x1 = W * 0.31;
      const slotW = ((x1 - x0) / cols) * 0.72;
      const slotH = rows === 1 ? H * 0.3 : H * 0.24;
      const rawSlots = grid(cols, rows, x0, x1, rows === 1 ? -H * 0.04 : -H * 0.2, H * 0.2, bz, slotW, slotH, 0.028);
      const collars: Box[] = [];
      const slots: Box[] = [...earSlots];
      for (const s of rawSlots) {
        const pt = portAt(s.p[0], s.p[1], bz - 0.006, s.s[0] * 0.86, s.s[1] * 0.82, 0.012, 0.024);
        collars.push(pt.collar);
        slots.push(pt.slot);
      }
      // SFP+ uplink cages to the right of the RJ45 bank.
      const sfpCount = narrow ? 2 : 4;
      const sfpX0 = W * 0.36;
      const sfpW = narrow ? 0.11 : 0.1;
      for (let i = 0; i < sfpCount; i++) {
        const sx = sfpX0 + (i % 2) * (sfpW + 0.04);
        const sy = sfpCount > 2 ? (i < 2 ? H * 0.19 : -H * 0.19) : 0;
        const cage = portAt(sx, sy, bz - 0.006, sfpW * 0.8, Math.min(H * 0.26, 0.1), 0.014, 0.032);
        collars.push(cage.collar);
        slots.push(cage.slot);
      }
      // Rear IEC power inlet.
      const iec = portAt(W * 0.36, 0, rz, 0.18, 0.12, 0.016, 0.024);
      collars.push(iec.collar);
      slots.push(iec.slot);

      const portLeds: Led[] = rawSlots
        .slice(0, Math.min(ports, rawSlots.length))
        .map((s) => ({ p: [s.p[0] - s.s[0] * 0.3, s.p[1] + s.s[1] * 0.62, bz + 0.006], role: 'port' }));
      const ventX0 = -W * 0.4;
      const ventX1 = -W * 0.32;
      const ventBack: Box = { p: [(ventX0 + ventX1) / 2, 0, bz - 0.004], s: [ventX1 - ventX0 + 0.04, H * 0.56, 0.012] };
      const vents = grid(5, 1, ventX0, ventX1, 0, 0, bz + 0.003, 0.014, H * 0.5, 0.012);
      return {
        ...empty,
        ears,
        bezel,
        seams,
        collars,
        slots,
        leds: [...leds, ...portLeds],
        ventBacks: [ventBack],
        vents,
        powerBtn,
        bevelRadius: 0.022,
      };
    }

    // Rackmount servers (1U / 2U / 4U)
    const units = Math.round(H / 0.4445);
    const bayRows = units === 1 ? 1 : units === 2 ? 2 : 3;
    const bayCols = narrow ? 2 : 4;
    const bx0 = -W / 2 + (narrow ? 0.44 : 0.72);
    const bayW = narrow ? 0.44 : 0.64;
    const bayGap = 0.055;
    const bayH = (H * 0.78) / bayRows - 0.045;
    const sleds: Box[] = [];
    const latches: Box[] = [];
    const driveLeds: Led[] = [];
    const slots: Box[] = [...earSlots];
    for (let r = 0; r < bayRows; r++)
      for (let c = 0; c < bayCols; c++) {
        const x = bx0 + c * (bayW + bayGap) + bayW / 2;
        const y = -H * 0.39 + (r + 0.5) * (bayH + 0.045);
        sleds.push({ p: [x, y, bz], s: [bayW, bayH, 0.03] });
        // Metallic drive-caddy release latch bar at the left side of each bay.
        latches.push({ p: [x - bayW * 0.38, y, bz + 0.02], s: [0.055, bayH * 0.72, 0.018] });
        // Subtle ventilation slot across each caddy face.
        slots.push({ p: [x + bayW * 0.08, y, bz + 0.016], s: [bayW * 0.56, Math.min(0.028, bayH * 0.2), 0.008] });
        driveLeds.push({ p: [x + bayW / 2 - 0.075, y + bayH / 2 - 0.055, bz + 0.024], role: 'drive' });
      }
    const vx0 = bx0 + bayCols * (bayW + bayGap) + 0.22;
    const vx1 = W / 2 - 0.22;
    const ventCols = Math.max(4, Math.floor((vx1 - vx0) / 0.075));
    const ventBacks: Box[] = [
      { p: [(vx0 + vx1) / 2, 0, bz - 0.004], s: [Math.max(0.2, vx1 - vx0 + 0.08), H * 0.62, 0.012] },
    ];
    const vents = grid(ventCols, 1, vx0, vx1, 0, 0, bz + 0.003, 0.022, H * 0.56, 0.012);

    // Rear dual PSU cages & RJ45 management/NIC collars.
    const collars: Box[] = [];
    const psuW = narrow ? 0.5 : 0.78;
    const psuH = Math.min(0.32, H * 0.72);
    for (const sx of [-1, 1]) {
      const p = portAt(sx * (W / 2 - psuW / 2 - 0.14), 0, rz, psuW * 0.62, psuH * 0.55, 0.02, 0.024);
      collars.push(p.collar);
      slots.push(p.slot);
    }
    const nicCount = narrow ? 2 : 4;
    for (let i = 0; i < nicCount; i++) {
      const nx = -((nicCount - 1) * 0.17) / 2 + i * 0.17;
      const p = portAt(nx, -H * 0.1, rz, 0.12, 0.1, 0.014, 0.022);
      collars.push(p.collar);
      slots.push(p.slot);
    }
    return {
      ...empty,
      ears,
      bezel,
      seams,
      sleds,
      latches,
      slots,
      collars,
      leds: [...leds, ...driveLeds],
      ventBacks,
      vents,
      powerBtn,
      bevelRadius: 0.022,
    };
  }

  if (a === 'minipc') {
    const footH = Math.min(0.032, H * 0.1);
    const feet = rubberFeet(W, H, D, 0.075, footH);
    const bezel: Box = { p: [0, footH * 0.35, D / 2 + 0.012], s: [W * 0.94, (H - footH) * 0.84, 0.026] };
    const bz = D / 2 + 0.028;
    const seams: Box[] = [
      ...bezelSeam(W * 0.94, (H - footH) * 0.84, D / 2 + 0.003, 0.01),
      // Top/body seam line near rear and sides.
      { p: [0, H * 0.28, 0], s: [W + 0.004, 0.008, D * 0.92] },
    ];
    const powerBtn: PowerBtn = {
      p: [-W * 0.39, footH * 0.35, bz + 0.004],
      r: 0.038,
      ringR: 0.056,
      face: '+z',
    };
    const usbA = portAt(-W * 0.25, footH * 0.25, bz - 0.002, 0.1, 0.055, 0.011, 0.02, true);
    const usbC = portAt(-W * 0.135, footH * 0.25, bz - 0.002, 0.072, 0.034, 0.009, 0.02);
    const audio = portAt(-W * 0.055, footH * 0.25, bz - 0.002, 0.026, 0.026, 0.008, 0.016);
    // Rear I/O collars (RJ45, dual DP/HDMI, DC barrel).
    const rNic = portAt(-W * 0.28, footH * 0.25, rz, 0.13, 0.1, 0.014, 0.022);
    const rDp1 = portAt(-W * 0.09, footH * 0.25, rz, 0.11, 0.052, 0.012, 0.02);
    const rDp2 = portAt(W * 0.07, footH * 0.25, rz, 0.11, 0.052, 0.012, 0.02);
    const rDc = portAt(W * 0.28, footH * 0.25, rz, 0.06, 0.06, 0.014, 0.022);
    // Multi-slat intake grille on right side of front bezel over dark recessed cavity.
    // Top uses individual louver slots directly on the brushed aluminum lid (no big black square).
    const gx0 = W * 0.04;
    const gx1 = W * 0.41;
    const ventBacks: Box[] = [
      { p: [(gx0 + gx1) / 2, footH * 0.35, bz - 0.003], s: [gx1 - gx0 + 0.05, H * 0.44, 0.012] },
    ];
    const vents: Box[] = [
      ...grid(12, 1, gx0, gx1, footH * 0.35, footH * 0.35, bz + 0.004, 0.018, H * 0.4, 0.012),
      ...grid(7, 3, -W * 0.32, W * 0.32, 0, 0, 0, 0.11, 0.008).map((b, i) => ({
        p: [b.p[0], H / 2 + 0.004, -D * 0.22 + Math.floor(i / 7) * D * 0.12] as [number, number, number],
        s: [0.11, 0.008, 0.022] as [number, number, number],
      })),
    ];
    return {
      ...empty,
      bezel,
      seams,
      feet,
      powerBtn,
      ventBacks,
      vents,
      collars: [usbA.collar, usbC.collar, audio.collar, rNic.collar, rDp1.collar, rDp2.collar, rDc.collar],
      slots: [usbA.slot, usbC.slot, audio.slot, rNic.slot, rDp1.slot, rDp2.slot, rDc.slot],
      accents: usbA.accent ? [usbA.accent] : [],
      leds: [
        { p: [-W * 0.39, -H * 0.22, bz + 0.005], role: 'power' },
        { p: [-W * 0.32, -H * 0.22, bz + 0.005], role: 'link' },
      ],
      bevelRadius: 0.036,
    };
  }

  if (a === 'sbc') {
    const footH = Math.min(0.024, H * 0.09);
    const feet = rubberFeet(W, H, D, 0.042, footH);
    const seams: Box[] = [
      { p: [0, H * 0.1, 0], s: [W + 0.003, 0.008, D + 0.003] },
    ];
    // Metallic front port collars mimicking dual USB stacks + RJ45 + LED lenses.
    const u3 = portAt(-W * 0.28, -H * 0.02, fz - 0.002, 0.12, 0.12, 0.012, 0.022, true);
    const u2 = portAt(-W * 0.04, -H * 0.02, fz - 0.002, 0.12, 0.12, 0.012, 0.022);
    const rj = portAt(W * 0.23, 0, fz - 0.002, 0.14, 0.11, 0.013, 0.024);
    // Side micro-HDMI / USB-C collars on rear edge.
    const usbc = portAt(-W * 0.28, -H * 0.08, rz, 0.085, 0.036, 0.01, 0.018);
    const hdmi1 = portAt(-W * 0.04, -H * 0.08, rz, 0.068, 0.036, 0.01, 0.018);
    const hdmi2 = portAt(W * 0.14, -H * 0.08, rz, 0.068, 0.036, 0.01, 0.018);
    const ventBacks: Box[] = [];
    const vents: Box[] = grid(5, 3, -W * 0.26, W * 0.26, 0, 0, 0, 0.068, 0.007).map((b, i) => ({
      p: [b.p[0], H / 2 + 0.004, -D * 0.2 + Math.floor(i / 5) * D * 0.15] as [number, number, number],
      s: [0.068, 0.007, 0.018] as [number, number, number],
    }));
    return {
      ...empty,
      feet,
      seams,
      ventBacks,
      vents,
      collars: [u3.collar, u2.collar, rj.collar, usbc.collar, hdmi1.collar, hdmi2.collar],
      slots: [u3.slot, u2.slot, rj.slot, usbc.slot, hdmi1.slot, hdmi2.slot],
      accents: u3.accent ? [u3.accent] : [],
      leds: [
        { p: [W * 0.4, H * 0.22, fz + 0.002], role: 'power' },
        { p: [W * 0.4, -H * 0.02, fz + 0.002], role: 'link' },
      ],
      bevelRadius: 0.032,
    };
  }

  if (a === 'nas') {
    const footH = Math.min(0.06, H * 0.04);
    const feet = rubberFeet(W, H, D, 0.11, footH);
    const bezel: Box = { p: [0, footH * 0.4, D / 2 + 0.012], s: [W * 0.96, (H - footH) * 0.94, 0.028] };
    const bz = D / 2 + 0.03;
    const seams: Box[] = bezelSeam(W * 0.96, (H - footH) * 0.94, D / 2 + 0.003, 0.012);
    const bayW = W * 0.175;
    const sleds = grid(4, 1, -W * 0.25, W * 0.34, -H * 0.05 + footH * 0.4, -H * 0.05 + footH * 0.4, bz, bayW, H * 0.72, 0.032);
    const latches: Box[] = sleds.map((s) => ({
      p: [s.p[0], s.p[1] - s.s[1] * 0.38, bz + 0.02],
      s: [bayW * 0.74, 0.075, 0.018],
    }));
    const vents: Box[] = sleds.flatMap((s) => [
      { p: [s.p[0], s.p[1] + s.s[1] * 0.26, bz + 0.018] as [number, number, number], s: [bayW * 0.7, 0.016, 0.01] as [number, number, number] },
      { p: [s.p[0], s.p[1] + s.s[1] * 0.21, bz + 0.018] as [number, number, number], s: [bayW * 0.7, 0.016, 0.01] as [number, number, number] },
    ]);
    const powerBtn: PowerBtn = {
      p: [-W * 0.41, -H * 0.26, bz + 0.005],
      r: 0.042,
      ringR: 0.062,
      face: '+z',
    };
    const fUsb = portAt(-W * 0.41, -H * 0.39, bz - 0.002, 0.09, 0.052, 0.011, 0.02, true);
    // Rear twin fan grilles + dual RJ45 collars + DC power.
    const rNic1 = portAt(-W * 0.28, -H * 0.32, rz, 0.13, 0.11, 0.014, 0.022);
    const rNic2 = portAt(-W * 0.1, -H * 0.32, rz, 0.13, 0.11, 0.014, 0.022);
    const rDc = portAt(W * 0.25, -H * 0.32, rz, 0.08, 0.08, 0.014, 0.022);
    const ventBacks: Box[] = [
      { p: [-W * 0.22, H * 0.12, rz - 0.002], s: [W * 0.4, H * 0.4, 0.01] },
      { p: [W * 0.22, H * 0.12, rz - 0.002], s: [W * 0.4, H * 0.4, 0.01] },
    ];
    const rearGrille = [
      ...grid(1, 7, -W * 0.22, -W * 0.22, -H * 0.05, H * 0.29, rz - 0.008, W * 0.36, 0.016, 0.01),
      ...grid(1, 7, W * 0.22, W * 0.22, -H * 0.05, H * 0.29, rz - 0.008, W * 0.36, 0.016, 0.01),
    ];
    return {
      ...empty,
      bezel,
      seams,
      feet,
      sleds,
      latches,
      powerBtn,
      ventBacks,
      vents: [...vents, ...rearGrille],
      collars: [fUsb.collar, rNic1.collar, rNic2.collar, rDc.collar],
      slots: [fUsb.slot, rNic1.slot, rNic2.slot, rDc.slot],
      accents: fUsb.accent ? [fUsb.accent] : [],
      leds: [
        { p: [-W * 0.41, H * 0.3, bz + 0.006], role: 'power' },
        { p: [-W * 0.41, H * 0.18, bz + 0.006], role: 'status' },
        { p: [-W * 0.41, H * 0.06, bz + 0.006], role: 'link' },
        ...sleds.map((s) => ({ p: [s.p[0], H * 0.38, bz + 0.012] as [number, number, number], role: 'drive' as const })),
      ],
      bevelRadius: 0.048,
    };
  }

  if (a === 'tower') {
    const footH = Math.min(0.11, H * 0.032);
    const feet = rubberFeet(W, H, D, 0.14, footH);
    const bezel: Box = { p: [0, footH * 0.4, D / 2 + 0.016], s: [W * 0.92, (H - footH) * 0.95, 0.034] };
    const bz = D / 2 + 0.036;
    const sH = (H - footH) * 0.9;
    const sD = D * 0.9;
    const seams: Box[] = [
      ...bezelSeam(W * 0.92, (H - footH) * 0.95, D / 2 + 0.003, 0.014),
      // Side panel perimeter hairline seam (4 thin edges, leaving the body finish visible).
      { p: [W / 2 + 0.003, footH * 0.4 + sH / 2, 0], s: [0.01, 0.016, sD] },
      { p: [W / 2 + 0.003, footH * 0.4 - sH / 2, 0], s: [0.01, 0.016, sD] },
      { p: [W / 2 + 0.003, footH * 0.4, sD / 2], s: [0.01, sH, 0.016] },
      { p: [W / 2 + 0.003, footH * 0.4, -sD / 2], s: [0.01, sH, 0.016] },
    ];
    const powerBtn: PowerBtn = {
      p: [-W * 0.3, H * 0.42, bz + 0.005],
      r: 0.052,
      ringR: 0.075,
      face: '+z',
    };
    // Front I/O strip near top of bezel.
    const fU3 = portAt(-W * 0.05, H * 0.35, bz - 0.002, 0.11, 0.06, 0.012, 0.022, true);
    const fU2 = portAt(W * 0.12, H * 0.35, bz - 0.002, 0.11, 0.06, 0.012, 0.022);
    const fUc = portAt(W * 0.28, H * 0.35, bz - 0.002, 0.075, 0.036, 0.01, 0.02);
    // Multi-slat front intake louver array over recessed cavity.
    const ventBacks: Box[] = [
      { p: [0, -H * 0.12, bz - 0.004], s: [W * 0.72, H * 0.62, 0.014] },
      { p: [0, H * 0.26, rz - 0.002], s: [W * 0.56, W * 0.56, 0.01] },
    ];
    const vents: Box[] = [
      ...grid(1, 14, 0, 0, -H * 0.4, H * 0.16, bz + 0.004, W * 0.66, 0.026, 0.014),
      // Rear exhaust louver bars.
      ...grid(1, 7, 0, 0, H * 0.26 - W * 0.22, H * 0.26 + W * 0.22, rz - 0.008, W * 0.52, 0.02, 0.01),
    ];
    // Rear I/O shield, PSU inlet, expansion bracket slots.
    const rIo = portAt(-W * 0.24, H * 0.24, rz, 0.24, 0.65, 0.016, 0.02);
    const rPsu = portAt(0, -H * 0.34, rz, W * 0.56, H * 0.12, 0.018, 0.024);
    const pcieSlots = grid(1, 4, 0, 0, -H * 0.16, H * 0.02, rz - 0.002, W * 0.54, 0.035, 0.012);
    return {
      ...empty,
      bezel,
      seams,
      feet,
      powerBtn,
      ventBacks,
      vents,
      collars: [fU3.collar, fU2.collar, fUc.collar, rIo.collar, rPsu.collar],
      slots: [fU3.slot, fU2.slot, fUc.slot, rIo.slot, rPsu.slot, ...pcieSlots],
      accents: fU3.accent ? [fU3.accent] : [],
      leds: [
        { p: [-W * 0.18, H * 0.42, bz + 0.006], role: 'power' },
        { p: [-W * 0.1, H * 0.42, bz + 0.006], role: 'link' },
      ],
      bevelRadius: 0.05,
    };
  }

  // Generic / fallback chassis: still beveled, grounded, with bezel seam, power ring, and recessed I/O.
  const footH = Math.min(0.04, H * 0.08);
  const feet = rubberFeet(W, H, D, Math.min(0.08, W * 0.08), footH);
  const bezel: Box = { p: [0, footH * 0.35, D / 2 + 0.012], s: [W * 0.92, (H - footH) * 0.84, 0.024] };
  const bz = D / 2 + 0.026;
  const gUsb = portAt(-W * 0.15, footH * 0.25, bz - 0.002, Math.min(0.11, W * 0.14), Math.min(0.06, H * 0.24), 0.011, 0.02, true);
  const gNic = portAt(0, footH * 0.25, rz, Math.min(0.13, W * 0.16), Math.min(0.1, H * 0.36), 0.012, 0.02);
  return {
    ...empty,
    bezel,
    seams: bezelSeam(W * 0.92, (H - footH) * 0.84, D / 2 + 0.003, 0.01),
    feet,
    powerBtn: { p: [-W * 0.34, footH * 0.35, bz + 0.004], r: Math.min(0.036, H * 0.1), ringR: Math.min(0.054, H * 0.15), face: '+z' },
    ventBacks: [{ p: [W * 0.22, footH * 0.35, bz - 0.003], s: [W * 0.34, H * 0.44, 0.012] }],
    vents: grid(8, 1, W * 0.08, W * 0.36, footH * 0.35, footH * 0.35, bz + 0.004, 0.016, H * 0.38, 0.012),
    collars: [gUsb.collar, gNic.collar],
    slots: [gUsb.slot, gNic.slot],
    accents: gUsb.accent ? [gUsb.accent] : [],
    leds: [{ p: [-W * 0.26, -H * 0.2, bz + 0.005], role: 'power' }],
    bevelRadius: 0.034,
  };
}

export const LED_SIZE = LED;
