import type { HardwareProfile } from './registry';
import { aioCooler, fan, gpuCard, heatsink, m2, rj45, sfp, sodimm, times } from './kit';
import { chassisFont, classifyGpu, type Branding } from './branding';
import { Builder, box, cyl, lettering, text, type AssemblyModel, type Mat, type Shape } from './shapes';

/**
 * Procedural assemblies for switches, mini PCs, NAS boxes, towers and generic single-board
 * computers. Millimetres, +z is the front, y up, origin at the footprint centre. Covers are left
 * off ("X-ray") so the inside reads from the default three-quarter view.
 */

const hasPart = (p: HardwareProfile) => (id: string) => p.parts.some((x) => x.id === id);
const countOf = (p: HardwareProfile) => (id: string, d: number) => p.parts.find((x) => x.id === id)?.count ?? d;

/** 19″ 1U switch, USW-24-PoE size (442.4 × 43.7 × 285.6). */
export function switchAssembly(profile: HardwareProfile): AssemblyModel {
  const has = hasPart(profile);
  const count = countOf(profile);
  const W = 442.4;
  const H = 43.7;
  const D = 285.6;
  const front = D / 2;
  const rear = -D / 2;
  const b = new Builder();
  b.part(null, [
    box([0, 0.75, 0], [W, 1.5, D], 'chassis'),
    box([-W / 2 + 0.75, H / 2, 0], [1.5, H, D], 'chassis'),
    box([W / 2 - 0.75, H / 2, 0], [1.5, H, D], 'chassis'),
    box([0, H / 2, front - 0.75], [W, H, 1.5], 'chassisLight'),
    box([0, 2.3, -6], [W - 8, 1.6, D - 20], 'board'),
    ...heatsink([-20, 3.1, -30], 52, 18, 52, 12), // switch ASIC
    ...fan([-W / 2 + 40, 3 + 18, rear + 20], 36, 20),
  ]);
  // RJ45 block: two rows, groups of six columns.
  const ports = count('ports', 24);
  const cols = Math.ceil(ports / 2);
  const portX = (c: number) => -70 + c * 16.4 + Math.floor(c / 6) * 6;
  const rows = [12.2, 28.2];
  b.part(
    'ports',
    times(cols, (c) => rows.flatMap((y) => rj45([portX(c), y, front + 0.8], 1, 15.6, 13.4, 22))),
  );
  for (let c = 0; c < cols; c++) for (const y of rows) b.led([portX(c) + 5.2, y + (y > 20 ? 5 : -5), front + 0.95], 'ports', 'link');
  const sfps = has('sfp') ? count('sfp', 2) : 0;
  const sfpX0 = portX(cols - 1) + 30;
  if (sfps) {
    b.part('sfp', times(sfps, (i) => sfp([sfpX0 + i * 18, 20, front + 0.8])));
    for (let i = 0; i < sfps; i++) b.led([sfpX0 + i * 18, 30, front + 0.95], 'sfp', 'link');
  }
  const powerId = has('poe') ? 'poe' : 'power';
  if (has(powerId)) {
    b.part(powerId, box([W / 2 - 80, 3 + 14, rear + 85], [130, 28, 150], 'chassisLight'), box([W / 2 - 40, 16, rear + 12], [28, 20, 24], 'plastic'), box([W / 2 - 40, 16, rear - 0.05], [22, 14, 0.1], 'slot'));
    b.led([-W / 2 + 22, 30, front + 0.95], powerId, 'power');
  }
  if (has('mgmt')) b.part('mgmt', box([-W / 2 + 40, 22, front + 0.9], [34, 20, 1], 'package'), box([-W / 2 + 40, 22, front + 1.45], [30, 16, 0.1], 'slot'));
  // Model name on the bezel, between the management port and the first ports.
  if (profile.vendor) b.part(null, lettering([(-W / 2 + 60 + portX(0) - 10) / 2, 22, front + 0.02], portX(0) - 10 - (-W / 2 + 60) - 6, 10, profile.name, 4, { font: chassisFont('switch'), face: '+z', m: 'plastic' }));
  return b.build();
}

/** Business mini PC, OptiPlex Micro size (182 × 36 × 178), lid off. */
export function miniPcAssembly(profile: HardwareProfile): AssemblyModel {
  const has = hasPart(profile);
  const count = countOf(profile);
  const W = 182;
  const H = 36;
  const D = 178;
  const front = D / 2;
  const rear = -D / 2;
  const top = 4;
  const b = new Builder();
  b.part(null, [
    box([0, 0.75, 0], [W, 1.5, D], 'chassis'),
    box([-W / 2 + 0.75, H / 2, 0], [1.5, H, D], 'chassis'),
    box([W / 2 - 0.75, H / 2, 0], [1.5, H, D], 'chassis'),
    box([0, H / 2, front - 0.75], [W, H, 1.5], 'chassisLight'),
    box([0, H / 2, rear + 0.75], [W, H, 1.5], 'chassis'),
    box([0, 3.2, 0], [W - 6, 1.6, D - 6], 'board'),
    // Front USB-A pair and the power button.
    ...[-30, -10].map((x) => box([x, 12, front + 0.05], [13, 5.6, 0.2], 'slot')),
  ]);
  // CPU: cold plate on the package, copper heat pipe to a fin stack beside the blower.
  // CPU front-right of the blower; an L-shaped heat pipe runs to the fin stack at the rear.
  b.part('cpu', [
    box([20, top + 1, -5], [38, 2, 38], 'metalDark'),
    box([20, top + 4, -5], [44, 4, 44], 'metal'),
    cyl([4, top + 6.5, -40], 3, 70, 'gold', 'z'),
    cyl([-20, top + 6.5, -73], 3, 48, 'gold', 'x'),
    ...times(16, (i) => [box([-70 + i * 3.2, top + 12, -73], [1, 22, 28], 'metal')]),
  ]);
  if (has('fans')) b.part('fans', [cyl([-45, top + 9, -20], 26, 15, 'fan'), cyl([-45, top + 9.5, -20], 9, 16, 'plastic')]);
  const sticks = count('ram', 2);
  if (has('ram')) b.part('ram', times(sticks, (i) => sodimm([48, top + i * 6, 46])));
  const nvmeId = has('nvme') ? 'nvme' : null;
  if (nvmeId) b.slot('m2', nvmeId, m2([-35, top, 50]));
  if (has('nic')) {
    b.part('nic', rj45([45, top + 9, rear], -1), box([45, top + 0.6, rear + 34], [8, 1.2, 8], 'package'));
    b.led([51, top + 14.5, rear - 0.3], 'nic', 'link');
  }
  if (has('power')) {
    b.part('power', cyl([72, 18, rear - 2], 4, 6, 'metal', 'z'), box([72, 18, rear + 8], [12, 12, 16], 'plastic'));
    b.led([60, 12, front + 0.3], 'power', 'power');
  }
  return b.build();
}

/** Four-bay desktop NAS, DS923+ size (199 × 166 × 223); top and right side panel removed. */
export function nasAssembly(profile: HardwareProfile): AssemblyModel {
  const has = hasPart(profile);
  const count = countOf(profile);
  const W = 199;
  const H = 166;
  const D = 223;
  const front = D / 2;
  const rear = -D / 2;
  const b = new Builder();
  b.part(null, [
    box([0, 1, 0], [W, 2, D], 'chassis'),
    box([-W / 2 + 1, H / 2, 0], [2, H, D], 'chassis'),
    box([0, H / 2, rear + 1], [W, H, 2], 'chassis'),
    // Front frame around the bays and the status column at the left.
    box([0, H - 6, front - 2], [W, 12, 4], 'chassisLight'),
    box([0, 6, front - 2], [W, 12, 4], 'chassisLight'),
    box([-W / 2 + 14, H / 2, front - 2], [28, H, 4], 'chassisLight'),
  ]);
  // Bays: vertical 3.5″ drives in trays (26.1 wide × 101.6 tall × 147 deep), backplane behind.
  const bays = count('bays', 4);
  const bayX = (i: number) => -W / 2 + 46 + i * 39;
  for (let i = 0; i < bays; i++) {
    const x = bayX(i);
    const tray = [box([x, H / 2, front - 3], [37, H - 26, 6], 'plastic'), box([x, H / 2 + 20, front - 0.05], [26, 30, 0.1], 'slot')];
    b.slot('35', 'bays', [...tray, box([x, H / 2, front - 6 - 75], [26.1, 101.6, 147], 'metal'), box([x + 13.1, H / 2, front - 6 - 75], [0.4, 80, 120], 'label')], tray, [x, 24, front + 0.3]);
  }
  const backplaneZ = front - 6 - 152;
  b.part(null, box([0, H / 2, backplaneZ], [W - 8, H - 30, 2], 'pcb'));
  // Mainboard flat along the floor between the backplane and the rear panel.
  const boardZ = (backplaneZ + rear) / 2;
  b.part(null, box([0, 4, boardZ], [W - 10, 1.6, backplaneZ - rear - 6], 'board'));
  b.part('cpu', heatsink([-55, 4.8, boardZ], 40, 14, 40, 10));
  if (has('ram')) b.part('ram', times(count('ram', 2), (i) => sodimm([15, 4.8 + i * 6, boardZ])));
  b.part('fans', times(count('fans', 2), (i) => fan([-46 + i * 92, 110, rear + 16], 90, 25)));
  if (has('nic')) {
    const n = count('nic', 2);
    b.part('nic', times(n, (i) => rj45([30 + i * 20, 20, rear], -1)));
    for (let i = 0; i < n; i++) b.led([30 + i * 20 + 5, 25.5, rear - 0.3], 'nic', 'link');
  }
  if (has('pcie')) b.part('pcie', box([78, 9, boardZ], [8, 10, 50], 'plastic'), box([78, 30, rear + 2.6], [24, 44, 1.2], 'metal'), box([78, 30, rear - 0.05], [16, 34, 0.1], 'slot'));
  b.led([-W / 2 + 14, H - 30, front + 0.3], 'cpu', 'status');
  // Open top and right side: look down past the trays at the drives and the board.
  return b.viewFrom([0.85, 0.95, 0.7]).build();
}

/** ATX mid tower (210 × 450 × 450), right side panel off; the board hangs on the left wall. */
export function towerAssembly(profile: HardwareProfile, brand?: Branding): AssemblyModel {
  const has = hasPart(profile);
  const count = countOf(profile);
  const W = 210;
  const H = 450;
  const D = 450;
  const front = D / 2;
  const rear = -D / 2;
  const wallX = -W / 2 + 2;
  const boardX = wallX + 12; // board plane, components grow towards +x
  const b = new Builder();
  b.part(null, [
    box([wallX, H / 2, 0], [2, H, D], 'chassis'),
    box([0, 1, 0], [W, 2, D], 'chassis'),
    box([0, H - 1, 0], [W, 2, D], 'chassis'),
    box([0, H / 2, front - 1.5], [W, H, 3], 'chassisLight'),
    box([0, H / 2, rear + 1], [W, H, 2], 'chassis'),
    // PSU shroud floor.
    box([0, 96, -40], [W - 4, 2, D - 90], 'chassis'),
    // ATX board: 305 tall × 244 deep, rear-aligned.
    box([boardX, H - 30 - 152.5, rear + 20 + 122], [1.6, 305, 244], 'board'),
  ]);
  const cpuY = H - 110;
  const cpuZ = rear + 120;
  if (brand?.cpu?.cooler === 'aio-block') {
    // All-in-one: pump block on the CPU, radiator under the top panel.
    // The reported CPU is lettered on the pump cap.
    const cpuText = brand.cpu.ihsBrand || brand.cpu.ihsModel ? [lettering([boardX + 33.6, cpuY, cpuZ], 34, 22, brand.cpu.ihsBrand || brand.cpu.ihsModel, 5, { font: brand.cpu.font, face: '+x', sub: brand.cpu.ihsBrand ? brand.cpu.ihsModel : null })] : [];
    b.part('cpu', [...aioCooler([boardX, cpuY, cpuZ], H, -10), ...cpuText]);
  } else {
    // Tower cooler: fin stack sticking out from the board, heat pipes from the base; the reported
    // CPU is lettered on the top fin.
    const c = brand?.cpu;
    const cpuText = c && (c.ihsBrand || c.ihsModel) ? [lettering([boardX + 70, cpuY + 64.52, cpuZ], 100, 40, c.ihsBrand || c.ihsModel, 9, { font: c.font, sub: c.ihsBrand ? c.ihsModel : null, m: 'plastic' })] : [];
    b.part('cpu', [box([boardX + 4, cpuY, cpuZ], [6, 50, 50], 'metalDark'), ...times(4, (i) => [cyl([boardX + 40, cpuY - 18 + i * 12, cpuZ], 3, 66, 'gold', 'x')]), ...times(36, (i) => [box([boardX + 70, cpuY - 62 + i * 3.6, cpuZ], [120, 1, 110], 'metal')]), ...cpuText]);
  }
  if (has('ram')) {
    const n = count('ram', 4);
    const spreader = brand?.ram?.style === 'heatspreader';
    b.part(
      'ram',
      times(n, (i) => {
        const z = cpuZ + 72 + i * 8;
        return spreader
          ? [box([boardX + 16, cpuY, z], [31, 133, 1.2], 'pcb'), box([boardX + 22, cpuY, z], [42, 133, 6.4], 'metalDark'), box([boardX + 43.4, cpuY, z], [1, 128, 6.6], 'metal')]
          : [box([boardX + 16, cpuY, z], [31, 133, 1.2], 'pcb'), box([boardX + 18, cpuY, z + 1], [18, 110, 0.8], 'package')];
      }),
    );
  }
  // The graphics card: what the host reported, nothing if it reported none, the profile's
  // generic card if it reported nothing about adapters.
  // The generic card carries no lettering: only what the host reported is named.
  const generic = classifyGpu({ vendor: '', model: 'Graphics card' });
  const card = brand?.gpu === undefined ? (generic ? { ...generic, model: '' } : null) : brand.gpu;
  if (card && has('gpu')) b.part('gpu', gpuCard(card, [boardX + 1, cpuY - 150], rear));
  if (has('psu')) {
    b.part('psu', box([0, 45, rear + 82], [150, 86, 160], 'plastic'), box([0, 45, rear - 0.05], [60, 40, 0.1], 'slot'));
    b.led([60, H - 20, front + 0.2], 'psu', 'power');
  }
  if (has('bays')) {
    const n = count('bays', 2);
    // M.2 socket on the board face between the CPU and the graphics slot (the stick lies flat on
    // the vertical board, so it is thin along x).
    const mx = boardX + 0.8;
    const my = cpuY - 80;
    const mz = cpuZ;
    const stick = (dz: number, w: number, t: number, d: number, m: Mat, dx = 0): Shape => box([mx + dx + t / 2, my, mz + dz], [t, d, w], m);
    b.slot('m2', 'bays', [stick(0, 80, 0.8, 22, 'pcb'), stick(-26, 11, 1, 11, 'package', 0.8), stick(-4, 15, 1.2, 13, 'package', 0.8), stick(16, 15, 1.2, 13, 'package', 0.8), stick(39, 5, 1.6, 5, 'metal', 0.8)]);
    // Front-loading 3.5″ bays below the shroud line, drives flat.
    for (let i = 0; i < n; i++) {
      const y = 22 + i * 34;
      const tray = box([0, y, front - 4], [110, 30, 4], 'plastic');
      b.slot('35', 'bays', [tray, box([0, y, front - 4 - 77], [101.6, 26.1, 147], 'metal')], [tray], [45, 30 + i * 34, front + 0.2]);
    }
  }
  if (has('nic')) {
    b.part('nic', rj45([boardX + 12, H - 90, rear], -1));
    b.led([boardX + 17, H - 84.5, rear - 0.3], 'nic', 'link');
  }
  b.part('fans', [...fan([20, H - 140, front - 20], 120, 25), ...fan([20, cpuY, rear + 15], 120, 25)].slice(0, count('fans', 2) >= 2 ? 12 : 6));
  // Look in through the open right side.
  return b.viewFrom([1, 0.3, 0.42]).build();
}

/** Credit-card single-board computer, Raspberry Pi 4 layout (85 × 56). */
export function boardAssembly(profile: HardwareProfile): AssemblyModel {
  const has = hasPart(profile);
  const L = 85;
  const W = 56;
  const T = 4.6; // top face (3 mm standoffs + 1.6 mm PCB)
  const at = (x: number, y: number, h: number): [number, number, number] => [x - L / 2, T + h, W / 2 - y];
  const on = (x: number, y: number, w: number, d: number, h: number, m: Shape['m'], lift = 0): Shape => box(at(x, y, lift + h / 2), [w, h, d], m);
  const holes: [number, number][] = [
    [3.5, 3.5],
    [61.5, 3.5],
    [3.5, 52.5],
    [61.5, 52.5],
  ];
  const b = new Builder();
  b.part(null, [box([0, 3.8, 0], [L, 1.6, W], 'pcb'), ...holes.map(([x, y]) => cyl([x - L / 2, 1.5, W / 2 - y], 2.5, 3, 'gold')), ...holes.map(([x, y]) => cyl(at(x, y, 0.02), 1.35, 0.06, 'slot')), on(53.5, 3.5, 7, 12.5, 6, 'plastic')]);
  if (profile.vendor) b.part(null, text(at(31, 14, 0.02), 30, 4.4, profile.name, 2.6));
  b.part('soc', on(29, 32, 15, 15, 1.2, 'pcb'), on(29, 32, 12, 12, 1.0, 'metal', 1.2));
  b.part('ram', on(46, 32, 10, 15, 1.0, 'package'));
  b.part('eth', on(L + 2.5 - 10.75, 45.75, 21.5, 16, 13.5, 'metal'));
  b.led(at(L + 2.6, 50, 11.6), 'eth', 'link');
  b.part('usb2', on(L + 2 - 8.7, 9, 17.4, 13.1, 15.6, 'metal'));
  if (has('usb3')) b.part('usb3', on(L + 2 - 8.7, 27, 17.4, 13.1, 15.6, 'metal'), on(L + 2.05, 27, 0.1, 10.5, 1.9, 'usb3', 4.4), on(L + 2.05, 27, 0.1, 10.5, 1.9, 'usb3', 11.4));
  if (has('hdmi')) b.part('hdmi', [26, 39.5].map((x) => on(x, 2.25, 7.5, 6.5, 3.3, 'metal')));
  if (has('power')) b.part('power', on(11.2, 2.75, 9, 7.5, 3.3, 'metal'));
  b.part('gpio', on(32.5, 52.5, 50.8, 5.08, 2.5, 'plastic'), ...times(20, (i) => [51.23, 53.77].map((y) => on(32.5 - 24.13 + i * 2.54, y, 0.64, 0.64, 8.5, 'gold'))));
  b.part('sd', box(at(6.5, 28, -2.3), [15, 1.4, 12], 'metal'));
  b.slot('sd', 'sd', [box(at(-1.8, 28, -2.3), [1.6, 1.0, 11], 'plastic')]);
  b.led(at(1.6, 40, 0.4), 'soc', 'power').led(at(1.6, 42.6, 0.4), 'sd', 'activity');
  return b.build();
}
