import { layoutOf } from './profile';
import type { HardwareProfile } from './registry';
import { SLOT_MM, aioCooler, expansionCard, fan, gpuCard, perforation, rj45, times } from './kit';
import { cardPartId } from './cards';
import { classifyGpu, type Branding } from './branding';
import { Builder, box, cyl, lettering, rbox, type AssemblyModel, type Mat, type Shape } from './shapes';

const hasPart = (p: HardwareProfile) => (id: string) => p.parts.some((x) => x.id === id);
const countOf = (p: HardwareProfile) => (id: string, d: number) => p.parts.find((x) => x.id === id)?.count ?? d;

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
  // ATX board-level realism: anodized VRM heatsinks, chokes, solid caps, CMOS battery, ATX/EPS headers, PCH heatsink.
  b.part(null, [
    // Left & top VRM anodized heatsink blocks.
    rbox([boardX + 12, cpuY, rear + 48], [22, 92, 26], 'anodized', 1.2),
    rbox([boardX + 10, H - 46, cpuZ], [18, 22, 86], 'anodized', 1.2),
    // VRM ferrite chokes & cylindrical solid caps between heatsink and CPU socket.
    ...times(6, (i) => [
      rbox([boardX + 4, cpuY - 38 + i * 14, rear + 66], [6.4, 8, 8], 'metalDark', 0.4),
      cyl([boardX + 4.5, cpuY - 38 + i * 14, rear + 76], 3, 7, 'steel', 'x'),
    ]),
    // Rear I/O shield shroud cover.
    rbox([boardX + 16, H - 98, rear + 26], [30, 88, 16], 'chassis', 1.0),
    // 24-pin ATX & 8-pin EPS power headers.
    box([boardX + 5.5, cpuY - 12, rear + 248], [9.5, 52, 10], 'plastic'),
    box([boardX + 5.5, H - 38, rear + 64], [9.5, 10, 18], 'plastic'),
    // CR2032 CMOS coin battery & holder.
    cyl([boardX + 2.4, H - 255, rear + 188], 10, 3.2, 'plastic', 'x'),
    cyl([boardX + 4.1, H - 255, rear + 188], 9.2, 0.8, 'steel', 'x'),
    // PCH/chipset anodized heatsink.
    rbox([boardX + 5.5, H - 275, rear + 216], [9, 44, 42], 'anodized', 1.0),
  ]);
  if (brand?.cpu?.cooler === 'aio-block') {
    // All-in-one: pump block on the CPU, radiator under the top panel.
    // The reported CPU is lettered on the pump cap.
    const cpuText = brand.cpu.ihsBrand || brand.cpu.ihsModel ? [lettering([boardX + 33.6, cpuY, cpuZ], 34, 22, brand.cpu.ihsBrand || brand.cpu.ihsModel, 5, { font: brand.cpu.font, face: '+x', sub: brand.cpu.ihsBrand ? brand.cpu.ihsModel : null })] : [];
    b.part('cpu', [...aioCooler([boardX, cpuY, cpuZ], H, -10), ...cpuText]);
  } else {
    // Tower cooler: fin stack, copper heatpipes with top cap tips, dark anodized top plate, front axial fan.
    const c = brand?.cpu;
    const cpuText = c && (c.ihsBrand || c.ihsModel) ? [lettering([boardX + 70, cpuY + 64.52, cpuZ], 100, 40, c.ihsBrand || c.ihsModel, 9, { font: c.font, sub: c.ihsBrand ? c.ihsModel : null, m: 'plastic' })] : [];
    b.part('cpu', [
      rbox([boardX + 4, cpuY, cpuZ], [6, 50, 50], 'copper', 0.6),
      ...times(4, (i) => [cyl([boardX + 40, cpuY - 18 + i * 12, cpuZ], 3, 66, 'copper', 'x')]),
      ...times(36, (i) => [box([boardX + 70, cpuY - 62 + i * 3.6, cpuZ], [120, 1, 110], 'metal')]),
      // Dark anodized top cover with exposed copper heatpipe tips.
      rbox([boardX + 70, cpuY + 63.6, cpuZ], [120, 1.8, 110], 'anodized', 0.4),
      ...times(4, (i) => [cyl([boardX + 54 + i * 12, cpuY + 64.8, cpuZ - 32], 2.8, 1.4, 'copper')]),
      ...times(4, (i) => [cyl([boardX + 54 + i * 12, cpuY + 64.8, cpuZ + 32], 2.8, 1.4, 'copper')]),
      ...cpuText,
    ]);
  }
  if (has('ram')) {
    const n = count('ram', 4);
    const installed = brand?.ramModules ? Math.min(n, brand.ramModules) : n;
    const spreader = brand?.ram?.style === 'heatspreader';
    b.part(
      'ram',
      times(n, (i) => {
        const z = cpuZ + 72 + i * 8;
        if (i >= installed) {
          return [
            box([boardX + 3, cpuY, z], [4.4, 133, 3.2], 'plastic'),
            box([boardX + 4, cpuY - 67.2, z], [6.4, 2.2, 2.6], 'plasticLight'),
            box([boardX + 4, cpuY + 67.2, z], [6.4, 2.2, 2.6], 'plasticLight'),
          ];
        }
        const fingers = times(12, (k) => [box([boardX + 1.5, cpuY - 56 + k * 10.2, z], [2.8, 4.2, 1.4], 'gold')]);
        const clips = [
          box([boardX + 4, cpuY - 67.2, z], [6.4, 2.2, 2.6], 'plasticLight'),
          box([boardX + 4, cpuY + 67.2, z], [6.4, 2.2, 2.6], 'plasticLight'),
        ];
        return spreader
          ? [box([boardX + 16, cpuY, z], [31, 133, 1.2], 'pcb'), ...fingers, ...clips, box([boardX + 22, cpuY, z], [42, 133, 6.4], 'anodized'), box([boardX + 43.4, cpuY, z], [1, 128, 6.6], 'steel')]
          : [box([boardX + 16, cpuY, z], [31, 133, 1.2], 'pcb'), ...fingers, ...clips, box([boardX + 18, cpuY, z + 1], [18, 110, 0.8], 'package')];
      }),
    );
  }
  // The graphics card: what the host reported, nothing if it reported none, the profile's
  // generic card if it reported nothing about adapters.
  // The generic card carries no lettering: only what the host reported is named.
  const generic = classifyGpu({ vendor: '', model: 'Graphics card' });
  const card = brand?.gpu === undefined ? (generic ? { ...generic, model: '' } : null) : brand.gpu;
  if (card && has('gpu')) b.part('gpu', gpuCard(card, [boardX + 1, cpuY - 150], rear));
  // Reported add-in cards (NICs, HBAs) in the slots below the graphics card, while they clear the
  // PSU shroud; any others are listed but not drawn.
  let slotY = card && has('gpu') ? cpuY - 150 - (Math.ceil(card.slots) + 1) * SLOT_MM : cpuY - 150;
  for (const c of (brand?.cards ?? []).filter((x) => x.addIn && x.form === 'pcie')) {
    if (slotY - 14 < 100) break;
    b.part(cardPartId(c), expansionCard(c, [boardX + 1, slotY], rear));
    slotY -= 2 * SLOT_MM;
  }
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
    // Front-loading bays below the shroud line, drives flat (3.5″ by default, or 2.5″ override).
    const bayForm = layoutOf(profile, 'tower')?.bayForm ?? '35';
    for (let i = 0; i < n; i++) {
      if (bayForm === '25') {
        const y = 18 + i * 24;
        const tray = box([0, y, front - 4], [78, 20, 4], 'plastic');
        b.slot('25', 'bays', [tray, box([0, y, front - 4 - 52], [70, 15, 100], 'metal')], [tray], [32, y + 6, front + 0.2]);
      } else {
        const y = 22 + i * 34;
        const tray = box([0, y, front - 4], [110, 30, 4], 'plastic');
        b.slot('35', 'bays', [tray, box([0, y, front - 4 - 77], [101.6, 26.1, 147], 'metal')], [tray], [45, 30 + i * 34, front + 0.2]);
      }
    }
  }
  if (has('nic')) {
    b.part('nic', rj45([boardX + 12, H - 90, rear], -1));
    b.led([boardX + 17, H - 84.5, rear - 0.3], 'nic', 'link');
  }
  const fans = [fan([20, H - 140, front - 20], 120, 25), fan([20, cpuY, rear + 15], 120, 25)];
  b.part('fans', fans.slice(0, count('fans', 2) >= 2 ? 2 : 1).flat());
  // Vents: a perforated intake behind the front fan, the exhaust grille round the rear fan, the PSU intake.
  b.part(null, perforation([20, H - 140, front + 0.02], 128, 128, 6.2, 4.2), perforation([20, cpuY, rear - 0.02], 118, 118, 6, 4, true), perforation([0, 45, rear - 0.02], 132, 74, 6, 4.2));
  // The right side panel, for the X-Ray view.
  b.shell(box([W / 2 - 1, H / 2, 0], [2, H, D], 'chassis'));
  // Look in through the open right side.
  return b.viewFrom([1, 0.3, 0.42]).build();
}
