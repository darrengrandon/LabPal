import { layoutOf, type BoardLayout, type Comp, type HardwareProfile, type MiniPcLayout, type NasLayout, type SwitchLayout } from './profile';
import { emptySodimmSlot, fan, heatsink, m2, perforation, rj45, sodimm, times } from './kit';
import { chassisFont, type Branding } from './branding';
import { Builder, box, cyl, lettering, rbox, text, type AssemblyModel, type Mat, type Shape, type V3 } from './shapes';
import { PI4_LAYOUT } from './catalog/sbc';

export { towerAssembly } from './tower';

/** Helper: deterministic VRM row (ferrite chokes + solid polymer caps) resting on board surface `top`. */
function vrmBank(startX: number, z: number, top: number, count: number, axis: 'x' | 'z' = 'x', pitch = 9): Shape[] {
  const out: Shape[] = [];
  for (let i = 0; i < count; i++) {
    const px = axis === 'x' ? startX + i * pitch : startX;
    const pz = axis === 'z' ? z + i * pitch : z;
    const capX = axis === 'x' ? px : px + 8;
    const capZ = axis === 'z' ? pz : pz + 8;
    out.push(rbox([px, top + 2.2, pz], [6.4, 4.4, 6.4], 'metalDark', 0.4));
    out.push(cyl([capX, top + 2.8, capZ], 2.6, 5.6, 'steel'));
    out.push(cyl([capX, top + 5.7, capZ], 1.8, 0.2, 'anodized'));
  }
  return out;
}

/** Helper: centrifugal blower fan with outer housing ring, hub, and 14 radial curved blades. */
function blowerFan(c: V3, r: number, h: number): Shape[] {
  const [x, y, z] = c;
  const hub = r * 0.34;
  const out: Shape[] = [
    cyl([x, y, z], r, h, 'slot'),
    cyl([x, y, z], hub, h + 0.6, 'plastic'),
    cyl([x, y + h / 2 + 0.35, z], hub * 0.72, 0.5, 'steel'),
  ];
  const rimSegs = 20;
  for (let i = 0; i < rimSegs; i++) {
    const a = (i / rimSegs) * Math.PI * 2;
    out.push({
      t: 'box',
      p: [x + Math.cos(a) * (r + 1.1), y, z + Math.sin(a) * (r + 1.1)],
      s: [2.2, h + 0.6, ((2 * Math.PI * (r + 1.1)) / rimSegs) * 1.12],
      m: 'fan',
      ry: -a,
    });
  }
  const blades = 14;
  const len = r - hub - 1.2;
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2;
    const mid = hub + len / 2;
    out.push({
      t: 'box',
      p: [x + Math.cos(a) * mid, y + 0.2, z + Math.sin(a) * mid],
      s: [len, h * 0.84, 1.3],
      m: 'fan',
      ry: -a + 0.42,
    });
  }
  return out;
}

/**
 * Procedural assemblies for switches, mini PCs, NAS boxes and single-board computers, shaped by
 * the profile's layout (see `profile.ts`). Millimetres, +z is the front, y up, origin at the
 * footprint centre. Covers are left off ("X-ray") so the inside reads from the default
 * three-quarter view. Only parts the profile lists are drawn.
 */

const hasPart = (p: HardwareProfile) => (id: string) => p.parts.some((x) => x.id === id);
const countOf = (p: HardwareProfile) => (id: string, d: number) => p.parts.find((x) => x.id === id)?.count ?? d;

// ---------------- switches ----------------

const SWITCH_DEFAULT: SwitchLayout = { kind: 'switch', W: 442.4, H: 43.7, D: 285.6, psu: true, fan: true };

/**
 * Switch or gateway: RJ45 block (one row up to 12 ports, two rows above), SFP cages to its
 * right, a management / display zone at the left, an optional 3.5″ bay at the right; switch
 * ASIC (or the gateway CPU) under a heatsink, PSU and fan at the rear when it has them.
 */
export function switchAssembly(profile: HardwareProfile): AssemblyModel {
  const L = layoutOf(profile, 'switch') ?? SWITCH_DEFAULT;
  const has = hasPart(profile);
  const count = countOf(profile);
  const { W, H, D } = L;
  const front = D / 2;
  const rear = -D / 2;
  const desk = W < 300;
  const b = new Builder();
  b.part(null, [
    box([0, 0.75, 0], [W, 1.5, D], 'chassis'),
    box([-W / 2 + 0.75, H / 2, 0], [1.5, H, D], 'chassis'),
    box([W / 2 - 0.75, H / 2, 0], [1.5, H, D], 'chassis'),
    box([0, H / 2, front - 0.75], [W, H, 1.5], 'chassisLight'),
    // Distinct blue solder-mask board class for network switches.
    box([0, 2.3, -6], [W - 8, 1.6, D - 20], 'pcbBlue'),
    ...vrmBank(desk ? W * 0.12 : -W * 0.34, rear + 44, 3.1, desk ? 3 : 4, 'x', 10),
  ]);

  // Switch ASIC, or the gateway's CPU, under a finned heatsink.
  const s = Math.min(52, W * 0.3, D * 0.35);
  const sink = heatsink([desk ? 0 : -20, 3.1, desk ? -D * 0.15 : -30], s, Math.min(12, H - 8), s, 12);
  b.part(has('cpu') ? 'cpu' : null, sink);
  if (L.fan) b.part(null, fan([-W / 2 + 40, 3 + 18, rear + 20], 36, 20));

  const ports = has('ports') ? count('ports', 24) : 0;
  const sfps = has('sfp') ? count('sfp', 2) : 0;
  const rows = ports > 12 ? 2 : 1;
  const cols = Math.ceil(ports / rows);
  const leftW = desk ? 6 : L.lcd ? 50 : 44;
  const bayW = L.bay && has('bays') ? 110 : 0;
  const right = W / 2 - 8 - bayW;
  const sfpPitch = 16;
  const sfpZone = sfps ? sfps * sfpPitch + 8 : 0;
  const gap = cols > 6 ? 4 : 0;
  const groups = Math.ceil(cols / 6);
  const avail = right - sfpZone - (-W / 2 + leftW) - 6;
  const pitch = Math.min(16.4, (avail - (groups - 1) * gap) / Math.max(1, cols));
  const x0 = -W / 2 + leftW + 6 + pitch / 2;
  const portX = (c: number) => x0 + c * pitch + Math.floor(c / 6) * gap;
  const rowY = rows === 2 ? [H * 0.28, H * 0.645] : [Math.min(H / 2, 14)];
  if (ports) {
    b.part('ports', times(cols, (c) => rowY.filter((_, r) => c * rows + r < ports || rows === 1).flatMap((y) => rj45([portX(c), y, front + 0.8], 1, pitch - 0.6, 13.4, 22))));
    for (let c = 0; c < cols; c++) for (const y of rowY) b.led([portX(c) + (pitch - 0.6) / 3, y + (rows === 2 && y > H / 2 ? 5 : -5), front + 0.95], 'ports', 'link');
  }
  const sfpStart = (ports ? portX(cols - 1) + pitch / 2 + 10 : -W / 2 + leftW + 6) + 7.1;
  const sfpY = rows === 2 ? H / 2 - 1.85 : Math.min(H / 2, 14);
  const sfpDepth = Math.min(50, D * 0.4);
  if (sfps) {
    b.part('sfp', times(sfps, (i) => [box([sfpStart + i * sfpPitch, sfpY, front - sfpDepth / 2], [14.2, 9.8, sfpDepth], 'metal'), box([sfpStart + i * sfpPitch, sfpY, front + 0.05], [12, 8, 0.1], 'slot')]));
    for (let i = 0; i < sfps; i++) b.led([sfpStart + i * sfpPitch, sfpY + 7, front + 0.95], 'sfp', 'link');
  }
  if (bayW) {
    const x = W / 2 - 8 - bayW / 2;
    const tray = box([x, H / 2, front - 2], [bayW - 4, H - 8, 4], 'plastic');
    b.slot('35', 'bays', [tray, box([x, H / 2, front - 4 - 77], [101.6, 26.1, 147], 'metal')], [tray], [x + bayW / 2 - 10, H - 9, front + 0.3]);
  }

  const powerId = has('poe') ? 'poe' : 'power';
  if (has(powerId)) {
    if (L.psu) {
      const psuD = Math.min(150, D * 0.4);
      b.part(powerId, box([W / 2 - 80, 3 + 14, rear + 10 + psuD / 2], [130, 28, psuD], 'chassisLight'), box([W / 2 - 40, 16, rear + 12], [28, 20, 24], 'plastic'), box([W / 2 - 40, 16, rear - 0.05], [22, 14, 0.1], 'slot'));
    } else {
      b.part(powerId, box([W / 2 - 14, 9, rear + 5], [9, 9, 10], 'plastic'), box([W / 2 - 14, 9, rear - 0.05], [6, 6, 0.1], 'slot'));
    }
    b.led([-W / 2 + (desk ? 4 : 10), H * 0.69, front + 0.95], powerId, 'power');
  }
  if (has('lcd') && L.lcd) b.part('lcd', box([-W / 2 + 22, H / 2 + 2, front + 0.5], [30, 22, 1], 'package'), box([-W / 2 + 22, H / 2 + 2, front + 1.05], [26, 18, 0.1], 'slot'));
  if (has('mgmt')) {
    if (desk) b.part('mgmt', box([W / 4, 3.7, rear + 20], [10, 1.2, 10], 'package'));
    else if (L.lcd) b.part('mgmt', box([-W / 2 + 44, H / 2 - 6, front + 0.5], [8, 8, 1], 'package'));
    else b.part('mgmt', box([-W / 2 + 26, 22, front + 0.9], [28, 18, 1], 'package'), box([-W / 2 + 26, 22, front + 1.45], [24, 14, 0.1], 'slot'));
  }
  // Model name on the bezel above the management zone.
  if (profile.vendor && !desk) b.part(null, lettering([-W / 2 + leftW / 2 + 3, H - 5, front + 0.02], leftW - 6, 6, profile.name, 2.6, { font: chassisFont('switch'), face: '+z', m: 'plastic' }));
  return b.build();
}

// ---------------- mini PCs ----------------

const MINIPC_DEFAULT: MiniPcLayout = { kind: 'minipc', W: 182, H: 36, D: 178, cooler: 'blower', cpu: [20, -5], fan: [-45, -20, 26], ram: [48, 46], m2: [[-35, 50, 'x']], rj45: [45], power: 'barrel', frontUsb: 2 };

/** Mini PC with the lid off, shaped by its layout (business tiny, NUC-class or Mac mini). */
export function miniPcAssembly(profile: HardwareProfile, brand?: Branding): AssemblyModel {
  const L = layoutOf(profile, 'minipc') ?? MINIPC_DEFAULT;
  const has = hasPart(profile);
  const count = countOf(profile);
  const { W, H, D } = L;
  const front = D / 2;
  const rear = -D / 2;
  const under = !!L.under;
  const top = under ? 9.8 : 4; // board top face
  const b = new Builder();
  const [cx, cz] = L.cpu;
  const [fx, fz, fr] = L.fan;
  b.part(null, [
    box([0, 0.75, 0], [W, 1.5, D], 'chassis'),
    box([-W / 2 + 0.75, H / 2, 0], [1.5, H, D], 'chassis'),
    box([W / 2 - 0.75, H / 2, 0], [1.5, H, D], 'chassis'),
    box([0, H / 2, front - 0.75], [W, H, 1.5], 'chassisLight'),
    box([0, H / 2, rear + 0.75], [W, H, 1.5], 'chassis'),
    box([0, top - 0.8, 0], [W - 6, 1.6, D - 6], 'board'),
    // Board-level micro-detail: CR2032 CMOS battery, VRM power stage, PCH die, SMD decoupling caps.
    cyl([W / 2 - 22, top + 1.4, front - 26], 10, 2.8, 'plastic'),
    cyl([W / 2 - 22, top + 2.85, front - 26], 9.2, 0.8, 'steel'),
    rbox([W / 2 - 26, top + 0.7, 14], [14, 1.4, 14], 'package', 0.2),
    ...vrmBank(cx + 28, cz - 14, top, 4, 'z', 8.5),
    ...times(6, (i) => [box([cx - 24 + i * 4.5, top + 0.35, cz + 28], [2.4, 0.7, 1.4], 'copper')]),
    ...(under ? [-1, 1].flatMap((sx) => [-1, 1].map((sz) => box([sx * (W / 2 - 8), (top - 1.6 + 1.5) / 2, sz * (D / 2 - 8)], [4, top - 1.6 - 1.5, 4], 'metalDark'))) : []),
    ...times(L.frontUsb, (i) => [box([-W / 2 + 30 + i * 20, 12, front + 0.05], [13, 5.6, 0.2], 'slot')]),
    // Perforated intake across the right of the front panel.
    ...perforation([W / 4, H / 2, front + 0.02], W * 0.42, H * 0.62, 3.4, 2.1),
  ]);

  if (L.cooler === 'blower') {
    // Beveled cold plate with mounting screws, dual copper heatpipes, dense 24-fin stack & centrifugal blower.
    const finZ = rear + 16;
    const pipeX = cx - 16;
    b.part('cpu', [
      rbox([cx, top + 1.1, cz], [38, 2.2, 38], 'metalDark', 0.5),
      rbox([cx, top + 4.1, cz], [44, 3.8, 44], 'copper', 0.6),
      ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => cyl([cx + sx * 17, top + 6.2, cz + sz * 17], 1.8, 0.8, 'steel'))),
      cyl([pipeX, top + 6.5, (cz + finZ - 2) / 2], 3, cz - finZ + 2, 'copper', 'z'),
      cyl([pipeX + 8, top + 6.5, (cz + finZ - 2) / 2], 3, cz - finZ + 2, 'copper', 'z'),
      cyl([(fx + 1 + pipeX) / 2, top + 6.5, finZ], 3, pipeX - fx - 1, 'copper', 'x'),
      ...times(24, (i) => [box([fx - 26 + i * 2.25, top + 12, finZ], [0.75, 22, 28], 'metal')]),
    ]);
    if (has('fans')) b.part('fans', blowerFan([fx, top + 8.5, fz], fr, 14));
  } else if (L.cooler === 'fan') {
    // Copper plate and a finned block on the CPU; multi-blade fan blows down onto it.
    b.part('cpu', [rbox([cx, top + 1.5, cz], [40, 3, 40], 'copper', 0.5), ...heatsink([cx, top + 3, cz], 46, 12, 46, 14)]);
    if (has('fans')) b.part('fans', blowerFan([fx, top + 18, fz], fr, 5.5));
  } else {
    // Apple silicon: the package under a heat spreader and a heatsink block; a centrifugal fan.
    const hs = Math.min(60, W * 0.35);
    b.part('cpu', [box([cx, top + 0.6, cz], [hs * 0.55, 1.2, hs * 0.55], 'package'), box([cx, top + 1.6, cz], [hs * 0.68, 0.8, hs * 0.68], 'steel'), rbox([cx, top + 5, cz], [hs, 6, hs], 'anodized', 0.8), ...times(14, (i) => [box([cx - hs / 2 + 3 + i * ((hs - 6) / 13), top + 9, cz], [0.9, 2.2, hs - 4], 'metal')])]);
    if (has('fans')) b.part('fans', blowerFan([fx, top + 8, fz], fr, 11.5));
  }

  if (has('ram') && L.ram) {
    const [rx, rz] = L.ram;
    const totalSlots = count('ram', 2);
    const installed = brand?.ramModules ? Math.min(totalSlots, brand.ramModules) : totalSlots;
    b.part('ram', times(totalSlots, (i) => (i < installed ? sodimm([rx, under ? 1.6 + i * 3 : top + i * 6, rz]) : emptySodimmSlot([rx, under ? 1.6 + i * 3 : top + i * 6, rz]))));
  }
  if (has('nvme')) for (const [x, z, along] of L.m2) b.slot('m2', 'nvme', m2([x, under ? 1.6 : top, z], along));
  if (has('ssd') && L.ssd) b.part('ssd', L.ssd.map(([x, z]) => box([x, top + 0.6, z], [14, 1.2, 18], 'package')));

  if (has('nic')) {
    b.part('nic', [...L.rj45.flatMap((x) => rj45([x, top + 9, rear], -1)), ...(L.nicChip === false ? [] : L.rj45.map((x) => box([x, top + 0.6, rear + 34], [8, 1.2, 8], 'package')))]);
    for (const x of L.rj45) b.led([x + 6, top + 14.5, rear - 0.3], 'nic', 'link');
  }
  if (has('sfp') && L.sfp) {
    b.part('sfp', L.sfp.flatMap((x) => [box([x, top + 8, rear + 25], [14.2, 9.8, 50], 'metal'), box([x, top + 8, rear - 0.05], [12, 8, 0.1], 'slot')]));
    for (const x of L.sfp) b.led([x, top + 15, rear - 0.3], 'sfp', 'link');
  }
  if (has('pcie') && L.pcie !== undefined) {
    const px = L.pcie;
    b.part('pcie', box([px, top + 7, rear + 40], [10, 14, 6], 'plastic'), box([px, top + 14, rear + 0.6], [60, 12, 1.2], 'metal'), box([px, top + 14, rear - 0.05], [50, 8, 0.1], 'slot'));
  }
  for (const io of L.io ?? []) {
    if (!has(io.part)) continue;
    const y = io.y ?? top + 6;
    const z = io.face === 'rear' ? rear + 4 : front - 4;
    b.part(io.part, box([io.x, y, z], [io.w, io.h, 8], 'metal'), box([io.x, y, io.face === 'rear' ? rear - 0.05 : front + 0.05], [io.w * 0.8, io.h * 0.6, 0.1], 'slot'));
  }
  if (has('power')) {
    const px = L.powerX ?? W / 2 - 19;
    if (L.power === 'barrel') b.part('power', cyl([px, 18, rear - 2], 4, 6, 'metal', 'z'), box([px, 18, rear + 8], [12, 12, 16], 'plastic'));
    else if (L.power === 'usbc') b.part('power', box([px, top + 6, rear + 4], [9, 3.5, 8], 'metal'), box([px, top + 6, rear - 0.05], [7, 2, 0.1], 'slot'));
    else {
      const [x, z, w, d] = L.psu ?? [W / 4, 0, W / 4, D / 3];
      b.part('power', box([x, top + 11, z], [w, 22, d], 'plastic'), box([px, 14, rear + 3], [14, 10, 6], 'plastic'), box([px, 14, rear - 0.05], [10, 6, 0.1], 'slot'));
    }
    b.led([W / 2 - 22, 12, front + 0.3], 'power', 'power');
  }
  // The lid, for the X-Ray view.
  b.shell(box([0, H - 0.75, 0], [W, 1.5, D], 'chassis'));
  return b.build();
}

// ---------------- NAS ----------------

const NAS_DEFAULT: NasLayout = { kind: 'nas', W: 199, H: 166, D: 223, orientation: 'vertical', fanMm: 92, m2: 0 };

/**
 * NAS: hot-swap trays side by side (vertical drives, backplane behind) or drives stacked flat in
 * columns (tower builds); mainboard on the floor behind them, M.2 sockets underneath it, rear
 * fans, Ethernet and an optional PCIe slot at the back. Top and right side panel removed.
 */
export function nasAssembly(profile: HardwareProfile, brand?: Branding): AssemblyModel {
  const L = layoutOf(profile, 'nas') ?? NAS_DEFAULT;
  const has = hasPart(profile);
  const count = countOf(profile);
  const { W, H, D } = L;
  const front = D / 2;
  const rear = -D / 2;
  const vertical = L.orientation === 'vertical';
  const b = new Builder();
  b.part(null, [box([0, 1, 0], [W, 2, D], 'chassis'), box([-W / 2 + 1, H / 2, 0], [2, H, D], 'chassis'), box([0, H / 2, rear + 1], [W, H, 2], 'chassis'), box([0, H - 6, front - 2], [W, 12, 4], 'chassisLight'), box([0, 6, front - 2], [W, 12, 4], 'chassisLight')]);
  const bays = has('bays') ? count('bays', 4) : 0;
  const bayForm = L.bayForm ?? '35';
  let boardFront: number;
  if (vertical) {
    // Status column at the left; trays 26.1 wide × 101.6 tall × 147 deep (or 2.5″ SSDs), backplane behind.
    b.part(null, box([-W / 2 + 14, H / 2, front - 2], [28, H, 4], 'chassisLight'));
    const bayX = (i: number) => -W / 2 + 46 + i * 39;
    for (let i = 0; i < bays; i++) {
      const x = bayX(i);
      const tray = [
        box([x, H / 2, front - 3], [37, H - 26, 6], 'plastic'),
        box([x, H / 2 + 20, front - 0.05], [26, 30, 0.1], 'slot'),
        box([x, 28, front + 0.15], [24, 10, 0.4], 'steel'),
      ];
      if (bayForm === '25') b.slot('25', 'bays', [...tray, box([x, H / 2, front - 6 - 52], [15, 70, 100], 'metal'), box([x + 7.6, H / 2, front - 6 - 52], [0.4, 56, 82], 'label')], tray, [x, 24, front + 0.3]);
      else b.slot('35', 'bays', [...tray, box([x, H / 2, front - 6 - 75], [26.1, 101.6, 147], 'metal'), box([x + 13.1, H / 2, front - 6 - 75], [0.4, 80, 120], 'label')], tray, [x, 24, front + 0.3]);
    }
    const backplaneZ = front - 6 - 152;
    b.part(null, box([0, H / 2, backplaneZ], [W - 8, H - 30, 2], 'pcb'));
    boardFront = backplaneZ - 2;
    b.led([-W / 2 + 14, H - 30, front + 0.3], 'cpu', 'status');
  } else {
    // Drives flat in columns behind a plain front panel, bottom row first.
    const cols = Math.max(1, L.columns ?? 1);
    const pitchX = 114;
    for (let i = 0; i < bays; i++) {
      const c = i % cols;
      const r = Math.floor(i / cols);
      const x = -((cols - 1) * pitchX) / 2 + c * pitchX;
      const y = 14 + r * 32 + 15;
      const tray = box([x, y, front - 7], [110, 30, 6], 'plastic');
      if (bayForm === '25') b.slot('25', 'bays', [tray, box([x, y, front - 10 - 50], [70, 15, 100], 'metal')], [tray], [x + 45, y + 9, front - 3.7]);
      else b.slot('35', 'bays', [tray, box([x, y, front - 10 - 74], [101.6, 26.1, 147], 'metal')], [tray], [x + 45, y + 9, front - 3.7]);
    }
    boardFront = front - 166;
    b.led([W / 2 - 16, H - 20, front + 0.3], 'cpu', 'status');
  }
  // Mainboard (raised on standoffs, M.2 underneath) between the drives and the rear panel.
  const boardTop = 8.8;
  const depth = boardFront - rear - 6;
  const boardZ = rear + 3 + depth / 2;
  b.part(null, [
    box([0, boardTop - 0.8, boardZ], [W - 10, 1.6, depth], 'board'),
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => box([sx * (W / 2 - 12), 4.6, boardZ + sz * (depth / 2 - 6)], [4, 5.2, 4], 'metalDark'))),
    ...vrmBank(-W / 4 + 14, boardZ - depth * 0.25, boardTop, 3, 'x', 9),
  ]);
  const narrow = W < 150;
  const hs = Math.min(40, W * 0.25);
  const cpuX = narrow ? -W / 2 + 8 + hs / 2 : -W / 4;
  const cpuZ = narrow ? boardZ - 15 : boardZ;
  b.part('cpu', heatsink([cpuX, boardTop, cpuZ], hs, 14, hs, 10));
  if (has('ram')) {
    const totalSlots = count('ram', 2);
    const installed = brand?.ramModules ? Math.min(totalSlots, brand.ramModules) : totalSlots;
    b.part('ram', times(totalSlots, (i) => {
      const pos: V3 = narrow ? [0, boardTop + i * 6, boardZ + 20] : [cpuX + hs / 2 + 36.5, boardTop + i * 6, boardZ];
      return i < installed ? sodimm(pos) : emptySodimmSlot(pos);
    }));
  }
  if (has('nvme')) {
    const n = Math.min(count('nvme', L.m2), 2);
    for (let i = 0; i < n; i++) b.slot('m2', 'nvme', m2([0, 2.1, boardZ + (n > 1 ? (i ? 13 : -13) : 0)]));
  }
  const pcie = has('pcie');
  const pcieX = W / 2 - 22;
  if (has('fans')) {
    const n = count('fans', 2);
    const size = Math.min(L.fanMm, W / n - 8, H * 0.6);
    b.part('fans', times(n, (i) => fan([-W / 2 + (W * (i + 0.5)) / n, H - size / 2 - 14, rear + 16], size, 25)));
    // A round perforated grille in the rear panel behind each fan.
    b.part(null, times(n, (i) => perforation([-W / 2 + (W * (i + 0.5)) / n, H - size / 2 - 14, rear - 0.02], size, size, size / 13, size / 20, true)));
  }
  if (has('nic')) {
    const n = count('nic', 2);
    const nx = (i: number) => W / 2 - (pcie ? 50 : 20) - i * 20;
    b.part('nic', times(n, (i) => rj45([nx(i), boardTop + 16, rear], -1)));
    for (let i = 0; i < n; i++) b.led([nx(i) + 5, boardTop + 21.5, rear - 0.3], 'nic', 'link');
  }
  if (pcie) b.part('pcie', box([pcieX, boardTop + 5, boardZ], [8, 10, Math.min(50, depth - 6)], 'plastic'), box([pcieX, 34, rear + 2.6], [24, 44, 1.2], 'metal'), box([pcieX, 34, rear - 0.05], [16, 34, 0.1], 'slot'));
  // Open top and right side: look down past the trays at the drives and the board.
  // Right side panel and top cover, for the X-Ray view.
  b.shell(box([W / 2 - 1, H / 2, 0], [2, H, D], 'chassis'), box([0, H - 1, 0], [W, 2, D], 'chassis'));
  return b.viewFrom([0.85, 0.95, 0.7]).build();
}

// ---------------- single-board computers ----------------

/** M.2 stick on a board: length along x or y (board axes), on top or hanging under the PCB. */
function boardM2(at: (x: number, y: number) => [number, number], c: { x: number; y: number; along: 'x' | 'y'; under?: boolean; len?: number }, pcbTop: number, pcbBottom: number): { stick: Shape[]; blank: Shape[] } {
  const len = c.len ?? 80;
  const [x, z] = at(c.x, c.y);
  const sz = (l: number, w: number): [number, number] => (c.along === 'x' ? [l, w] : [w, l]);
  const off = (d: number): [number, number] => (c.along === 'x' ? [x + d, z] : [x, z - d]);
  const piece = (d: number, l: number, w: number, h: number, dy: number, m: Mat): Shape => {
    const [px, pz] = off(d);
    const [sx, sw] = sz(l, w);
    const y = c.under ? pcbBottom - dy - h / 2 : pcbTop + dy + h / 2;
    return box([px, y, pz], [sx, h, sw], m);
  };
  const conn = piece(-len / 2 + 1.5, 3, 18, 0.9, 0, 'gold');
  const chips = len >= 80 ? [piece(-len / 2 + 14, 11, 11, 1.0, 0.8, 'package'), piece(-4, 15, 13, 1.2, 0.8, 'package'), piece(16, 15, 13, 1.2, 0.8, 'package')] : len >= 42 ? [piece(-len / 2 + 12, 10, 10, 1.0, 0.8, 'package'), piece(8, 14, 13, 1.2, 0.8, 'package')] : [piece(1, 14, 14, 1.2, 0.8, 'package')];
  return { stick: [piece(0, len, 22, 0.8, 0, 'pcb'), ...chips, conn], blank: [conn] };
}

/** Single-board computer from its layout (the Raspberry Pi 4 arrangement when it has none). */
export function boardAssembly(profile: HardwareProfile): AssemblyModel {
  const lay: BoardLayout = layoutOf(profile, 'board') ?? PI4_LAYOUT;
  const has = hasPart(profile);
  const { L, W } = lay;
  const T = 4.6; // top face: 3 mm standoffs + 1.6 mm PCB
  const BOTTOM = 3;
  const at = (x: number, y: number, h: number): V3 => [x - L / 2, T + h, W / 2 - y];
  const xz = (x: number, y: number): [number, number] => [x - L / 2, W / 2 - y];
  const comp = (c: Comp): Shape => (c.under ? box([c.x - L / 2, BOTTOM - (c.lift ?? 0) - c.h / 2, W / 2 - c.y], [c.w, c.h, c.d], c.m) : box(at(c.x, c.y, (c.lift ?? 0) + c.h / 2), [c.w, c.h, c.d], c.m));
  const b = new Builder();
  const structure = Object.entries(lay.comps).filter(([id]) => id.startsWith('_')).flatMap(([, cs]) => cs.map(comp));
  const smd: Shape[] = [];
  for (let i = 0; i < 8; i++) {
    smd.push(box(at(L * 0.25 + i * 3.5, W * 0.2, 0.25), [1.4, 0.5, 0.9], i % 2 ? 'copper' : 'package'));
    smd.push(box(at(L * 0.25 + i * 3.5, W * 0.8, 0.25), [1.4, 0.5, 0.9], i % 2 ? 'package' : 'copper'));
  }
  b.part(null, [
    box([0, 3.8, 0], [L, 1.6, W], 'pcb'),
    ...lay.holes.map(([x, y]) => cyl([x - L / 2, 1.5, W / 2 - y], 2.5, 3, 'gold')),
    ...lay.holes.map(([x, y]) => cyl(at(x, y, 0.02), 2.4, 0.05, 'gold')),
    ...lay.holes.map(([x, y]) => cyl(at(x, y, 0.04), 1.35, 0.06, 'slot')),
    ...smd,
    ...structure,
  ]);
  if (profile.vendor && lay.label) b.part(null, text(at(lay.label.x, lay.label.y, 0.02), lay.label.w, 4.4, profile.name, 2.6));
  for (const [id, cs] of Object.entries(lay.comps)) if (!id.startsWith('_') && has(id)) b.part(id, cs.map(comp));
  const h = lay.header;
  if (h && has(h.part)) {
    const rowsY = h.rows === 2 ? [h.y - 1.27, h.y + 1.27] : [h.y];
    const x0 = h.x - ((h.perRow - 1) * 2.54) / 2;
    const pins = times(h.perRow, (i) => rowsY.map((y) => (h.pads ? cyl(at(x0 + i * 2.54, y, 0.03), 0.55, 0.06, 'gold') : box(at(x0 + i * 2.54, y, 8.5 / 2), [0.64, 8.5, 0.64], 'gold'))));
    b.part(h.part, h.pads ? pins : [box(at(h.x, h.y, 1.25), [h.perRow * 2.54, 2.5, h.rows * 2.54], 'plastic'), ...pins]);
  }
  for (const s of lay.m2 ?? []) {
    if (!has(s.part)) continue;
    const { stick, blank } = boardM2(xz, s, T, BOTTOM);
    b.slot('m2', s.part, stick, blank);
  }
  const sd = lay.sd;
  if (sd && has(sd.part)) {
    const left = sd.edge === 'left';
    b.part(sd.part, box(at(sd.x, sd.y, -2.3), left ? [15, 1.4, 12] : [12, 1.4, 15], 'metal'));
    b.slot('sd', sd.part, [box(left ? at(-1.8, sd.y, -2.3) : at(sd.x, -1.8, -2.3), left ? [1.6, 1.0, 11] : [11, 1.0, 1.6], 'plastic')]);
  }
  for (const l of lay.leds ?? []) if (has(l.part)) b.led(at(l.x, l.y, 0.4), l.part, l.role);
  return b.build();
}
