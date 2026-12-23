import type { HardwareProfile } from './registry';
import { dimm, drive25, drive35, fan, heatsink, m2, rj45, times } from './kit';
import { Builder, box, lettering, type AssemblyModel, type Shape } from './shapes';
import { chassisFont } from './branding';

/**
 * Rack server with the lid off, front (drive bays) towards +z. Sizes follow 19″ 1U/2U/4U
 * chassis (434 mm body, 42.8 / 86.8 / 175 mm high, ~720 mm deep). Front to back: drive cage
 * and backplane, fan wall, CPUs with heatsinks between DIMM banks, then PSUs, PCIe risers,
 * network card and management at the rear.
 */

const FORM = {
  rack1u: { H: 42.8, D: 734, rows: 2, perRow: 5, big: false, fan: 40, sink: 26 },
  rack2u: { H: 86.8, D: 715, rows: 2, perRow: 4, big: true, fan: 60, sink: 64 },
  rack4u: { H: 175, D: 740, rows: 3, perRow: 4, big: true, fan: 80, sink: 120 },
} as const;

export function serverAssembly(profile: HardwareProfile): AssemblyModel {
  const form = FORM[profile.archetype as keyof typeof FORM] ?? FORM.rack2u;
  const { H, D } = form;
  const W = 434;
  const has = (id: string) => profile.parts.some((p) => p.id === id);
  const count = (id: string, d: number) => profile.parts.find((p) => p.id === id)?.count ?? d;
  const b = new Builder();
  const front = D / 2;
  const rear = -D / 2;

  // Chassis tray: floor, side walls, rack ears, front control panels.
  b.part(null, [
    box([0, 0.75, 0], [W, 1.5, D], 'chassis'),
    box([-W / 2 + 0.75, H / 2, 0], [1.5, H, D], 'chassis'),
    box([W / 2 - 0.75, H / 2, 0], [1.5, H, D], 'chassis'),
    box([-W / 2 - 12, H / 2, front - 1], [24, H, 2], 'chassisLight'),
    box([W / 2 + 12, H / 2, front - 1], [24, H, 2], 'chassisLight'),
  ]);
  // Bezel lettering on the rack ears: maker on the left, model on the right (short names only).
  const ear = (x: number, value: string) => lettering([x, H - 9, front + 0.02], 21, 7, value, 3.2, { font: chassisFont('server'), face: '+z', m: 'plastic' });
  const model = profile.name.split(/\s+/).pop() ?? '';
  const ears = [profile.vendor && profile.vendor.length <= 8 ? ear(-W / 2 - 12, profile.vendor) : null, profile.vendor && /\d/.test(model) && model.length <= 8 ? ear(W / 2 + 12, model) : null].filter((s): s is Shape => s !== null);
  if (ears.length) b.part(null, ears);

  // Drive cage at the front.
  const cageDepth = form.big ? 165 : 115;
  const bayW = form.big ? 104 : 74;
  const bayH = form.big ? (H - 6) / form.rows : 17.5;
  const bayPitchX = bayW + (form.big ? 1.5 : 3);
  const bayStartX = -((form.perRow - 1) * bayPitchX) / 2 + (form.big ? 0 : 10);
  // Each bay is a slot: a caddy with a drive, or a blank caddy face when the host says it is empty.
  for (let r = 0; r < form.rows; r++)
    for (let i = 0; i < form.perRow; i++) {
      const x = bayStartX + i * bayPitchX;
      const y = 3 + bayH * (r + 0.5) + (form.big ? 0 : 1.5);
      const shapes = form.big ? drive35([x, y, front], bayW, bayH - 1) : drive25([x, y, front], bayW, bayH - 0.5);
      b.slot(form.big ? '35' : '25', 'bays', shapes, [shapes[0]!], [x + bayW / 2 - 6, y + bayH / 2 - 3.5, front + 0.3]);
    }
  const backplaneZ = front - cageDepth - 2;
  b.part(null, box([0, H / 2, backplaneZ], [W - 6, H - 6, 2], 'pcb'));

  // Fan wall.
  const fans = count('fans', form.fan === 40 ? 8 : 6);
  const fanDepth = form.fan === 40 ? 28 : 38;
  const fanZ = backplaneZ - 30 - fanDepth / 2;
  const fanPitch = (W - 20) / fans;
  b.part('fans', times(fans, (i) => fan([-W / 2 + 10 + fanPitch * (i + 0.5), 3 + Math.min(form.fan, H - 6) / 2, fanZ], Math.min(form.fan, H - 6, fanPitch - 4), fanDepth)));

  // Motherboard from the fan wall to the rear.
  const boardFront = fanZ - fanDepth / 2 - 10;
  const boardLen = boardFront - rear;
  b.part(null, box([0, 2.3, (boardFront + rear) / 2], [W - 8, 1.6, boardLen], 'board'));
  const top = 3.1;

  // CPUs between DIMM banks.
  const dimms = count('ram', 24);
  const perSide = Math.max(1, Math.floor(dimms / 4));
  const dimmLen = 133;
  const dimmH = Math.min(31, H - 8);
  const cpuZ = boardFront - 20 - dimmLen / 2;
  const sinkW = 90;
  const bankW = perSide * 7.6;
  const cpuX = [-(sinkW / 2 + bankW + 12), sinkW / 2 + bankW + 12];
  const ram: Shape[] = [];
  const cpu: Shape[] = [];
  for (const cx of cpuX) {
    cpu.push(box([cx, top + 1.5, cpuZ], [76, 3, 76], 'metalDark'), ...heatsink([cx, top + 3, cpuZ], sinkW, Math.min(form.sink, H - 10), 110, 22));
    for (const side of [-1, 1])
      for (let i = 0; i < perSide; i++) ram.push(...dimm([cx + side * (sinkW / 2 + 6 + i * 7.6), top, cpuZ], dimmLen, dimmH));
  }
  b.part('cpu', cpu);
  b.part('ram', ram);

  // Rear: PSUs at the right (stacked when there is room), risers in the middle, NIC at left.
  const psuH = 40;
  const psus = count('psu', 2);
  const stacked = H >= psuH * 2 + 4;
  b.part(
    'psu',
    times(psus, (i) => {
      const x = stacked ? W / 2 - 46 : i === 0 ? W / 2 - 46 : -W / 2 + 46;
      const y = stacked ? 3 + psuH / 2 + i * (psuH + 1) : 3 + psuH / 2 - 1;
      return [box([x, y, rear + 101], [86, Math.min(psuH, H - 4), 202], 'chassisLight'), box([x, y, rear - 0.05], [70, Math.min(psuH, H - 4) * 0.6, 0.1], 'slot')];
    }),
  );
  for (let i = 0; i < psus; i++) {
    const x = stacked ? W / 2 - 20 : i === 0 ? W / 2 - 20 : -W / 2 + 20;
    b.led([x, stacked ? 3 + psuH * 0.8 + i * (psuH + 1) : psuH * 0.8, rear - 0.3], 'psu', 'power');
  }

  const leftEdge = stacked ? -W / 2 + 8 : -W / 2 + 96;
  const rightEdge = W / 2 - 96;
  const nicX = leftEdge + 60; // leaves room for the management port at the far left
  const ports = 4;
  b.part('nic', [box([nicX + 5, top + 10, rear + 55], [80, 1.6, 100], 'pcb'), ...times(ports, (i) => rj45([nicX - 30 + i * 19.5, top + 20, rear], -1))]);
  for (let i = 0; i < ports; i++) b.led([nicX - 30 + i * 19.5 + 5, top + 25.5, rear - 0.3], 'nic', 'link');

  if (has('pcie')) {
    const risers = form.big ? 3 : 2;
    const span = rightEdge - (nicX + 55);
    const rw = Math.min(100, span / risers - 6);
    b.part(
      'pcie',
      times(risers, (i) => {
        const x = nicX + 55 + (span / risers) * (i + 0.5);
        const rh = Math.min(H - 8, form.big ? 76 : 32);
        return [box([x, top + rh / 2, rear + 85], [rw, rh, 170], 'metalDark'), box([x, top + rh / 2, rear - 0.05], [rw * 0.8, rh * 0.7, 0.1], 'slot')];
      }),
    );
  }
  if (has('idrac')) {
    b.part('idrac', box([nicX, top + 1, rear + 170], [14, 1.4, 14], 'package'), rj45([leftEdge + 4 + 8, top + 8, rear], -1));
  }
  // Optional M.2 boot card (BOSS-style) flat on the board between the CPUs' DIMMs and the rear I/O.
  const bootZ = Math.max(rear + 215, cpuZ - dimmLen / 2 - 75);
  for (const dz of [-14, 14]) b.optionalSlot('m2', m2([0, top + 6.6, bootZ + dz]), 'boot', [box([0, top + 5.8, bootZ], [96, 1.6, 58], 'pcb'), ...[-40, 40].map((dx) => box([dx, top + 2.5, bootZ], [5, 5, 5], 'metalDark'))]);
  return b.build();
}
