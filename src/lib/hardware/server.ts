import { layoutOf, type HardwareProfile, type ServerLayout } from './profile';
import { dimm, drive25, drive35, emptyDimmSlot, fan, heatsink, m2, rj45, times } from './kit';
import { Builder, box, cyl, lettering, rbox, type AssemblyModel, type Shape, type V3 } from './shapes';
import { chassisFont, type Branding, type GpuProfile } from './branding';
import { cardPartId, type CardProfile } from './cards';

/**
 * Rack server with the lid off, front (drive bays) towards +z. Sizes follow 19″ 1U/2U/4U
 * chassis (434 mm body, 42.8 / 86.8 / 175 mm high, ~720 mm deep). Front to back: drive cage
 * and backplane, fan wall, CPUs with heatsinks between DIMM banks, then PSUs, PCIe risers,
 * network card and management at the rear. Bays follow the layout: 3.5″ drives lie flat four
 * across; 2.5″ drives lie flat in two rows in 1U and stand on edge in one row from 2U.
 */

const FORM = {
  rack1u: { H: 42.8, D: 734, fan: 40, sink: 26 },
  rack2u: { H: 86.8, D: 715, fan: 60, sink: 64 },
  rack4u: { H: 175, D: 740, fan: 80, sink: 120 },
} as const;

const DEFAULT_BAYS: Record<keyof typeof FORM, Pick<ServerLayout, 'bays' | 'bayForm'>> = { rack1u: { bays: 10, bayForm: '25' }, rack2u: { bays: 8, bayForm: '35' }, rack4u: { bays: 12, bayForm: '35' } };

/** A 2.5″ drive standing on edge in a tall caddy, front face at `front`. */
function drive25v(front: V3, w: number, h: number): Shape[] {
  const [x, y, z] = front;
  return [box([x, y, z - 1.5], [w, h, 3], 'plastic'), box([x, y, z - 3 - 50], [Math.min(15, w - 2), 70, 100], 'metal'), box([x, y + h * 0.15, z - 0.1], [w * 0.5, h * 0.5, 0.4], 'slot')];
}

/**
 * A card lying flat in a riser: PCB, a passive heatsink (or a GPU's shroud) under it, ports in the
 * rear bracket, lettering on top. `y` is the riser floor; the card fills `w` × `h` × its length.
 */
function riserCard(c: GpuProfile | CardProfile, x: number, y: number, rear: number, w: number, h: number): Shape[] {
  const gpu = 'shroud' in c;
  const L = Math.min(gpu ? c.lengthMm : Math.max(60, c.lengthMm), 240);
  const pcbY = y + h * 0.55;
  const zc = rear + 4 + L / 2;
  const name = gpu ? `${c.brand} ${c.model}`.trim() : c.name;
  const out: Shape[] = [box([x, pcbY, zc], [w - 6, 1.6, L], 'pcb'), box([x, (y + pcbY) / 2, rear + 0.8], [w - 4, pcbY - y - 2, 1.6], 'metal')];
  if (gpu) out.push(box([x, (y + 1 + pcbY - 0.2) / 2, zc], [w - 8, pcbY - y - 1.4, L - 6], c.colourway.shroud));
  else out.push(box([x, pcbY - 1, zc + 10], [30, 2, 30], 'metalDark'), ...times(7, (i) => [box([x - 12 + i * 4, pcbY - 6, zc + 10], [1.2, 8, 30], 'metal')]));
  if (!gpu && c.cage && c.ports) for (let i = 0; i < c.ports; i++) out.push(box([x - (w - 20) / 2 + 8 + i * 18, pcbY + 6, rear + 11], [14.2, 9.8, 18], 'metal'));
  out.push(lettering([x, pcbY + 1.62, zc + L * 0.15], Math.min(L * 0.5, 90), (w - 10) * 0.6, name, (w - 10) * 0.12, { font: c.font, rot: 90, sub: gpu ? c.vram : c.speed }));
  return out;
}

export function serverAssembly(profile: HardwareProfile, brand?: Branding): AssemblyModel {
  const key = (profile.archetype in FORM ? profile.archetype : 'rack2u') as keyof typeof FORM;
  const form = FORM[key];
  const lay = layoutOf(profile, 'server') ?? { kind: 'server' as const, ...DEFAULT_BAYS[key], sockets: 2 as const };
  const { H, D } = form;
  const W = 434;
  const has = (id: string) => profile.parts.some((p) => p.id === id);
  const count = (id: string, d: number) => profile.parts.find((p) => p.id === id)?.count ?? d;
  const b = new Builder();
  const front = D / 2;
  const rear = -D / 2;

  // Chassis tray: floor, side walls, rack ears.
  b.part(null, [
    box([0, 0.75, 0], [W, 1.5, D], 'chassis'),
    box([-W / 2 + 0.75, H / 2, 0], [1.5, H, D], 'chassis'),
    box([W / 2 - 0.75, H / 2, 0], [1.5, H, D], 'chassis'),
    box([-W / 2 - 12, H / 2, front - 1], [24, H, 2], 'chassisLight'),
    box([W / 2 + 12, H / 2, front - 1], [24, H, 2], 'chassisLight'),
  ]);
  // Bezel lettering on the rack ears: maker on the left, model on the right (short names only).
  const ear = (x: number, value: string) => lettering([x, H - 9, front + 0.02], 21, 7, value, 3.2, { font: chassisFont('server'), face: '+z', m: 'plastic' });
  const model = profile.name.split(/\s+/).find((t) => /\d/.test(t)) ?? '';
  const ears = [profile.vendor && profile.vendor.length <= 8 ? ear(-W / 2 - 12, profile.vendor) : null, profile.vendor && model.length <= 8 ? ear(W / 2 + 12, model) : null].filter((s): s is Shape => s !== null);
  if (ears.length) b.part(null, ears);
  // Status LCD on the left control panel.
  if (lay.lcd && has('lcd')) b.part('lcd', box([-W / 2 - 12, H / 2 - 4, front + 0.3], [18, 10, 0.6], 'package'), box([-W / 2 - 12, H / 2 - 4, front + 0.65], [15, 7, 0.1], 'slot'));

  // Drive cage at the front. Each bay is a slot: a caddy with a drive, or a blank caddy face when
  // the host says it is empty.
  const bays = has('bays') ? count('bays', lay.bays) : 0;
  const lff = lay.bayForm === '35';
  const standing = !lff && key !== 'rack1u';
  const cageDepth = lff ? 165 : 115;
  if (lff) {
    const perRow = Math.min(4, bays);
    const rows = Math.ceil(bays / 4);
    const bayH = (H - 6) / rows;
    const pitch = 105.5;
    for (let i = 0; i < bays; i++) {
      const r = Math.floor(i / 4);
      const x = -((perRow - 1) * pitch) / 2 + (i % 4) * pitch;
      const y = 3 + bayH * (r + 0.5);
      const shapes = drive35([x, y, front], 104, bayH - 1);
      b.slot('35', 'bays', shapes, [shapes[0]!], [x + 104 / 2 - 6, y + bayH / 2 - 3.5, front + 0.3]);
    }
  } else if (standing) {
    const pitch = Math.min(18, (W - 14) / Math.max(1, bays));
    const h = H - 8;
    for (let i = 0; i < bays; i++) {
      const x = -((bays - 1) * pitch) / 2 + i * pitch;
      const shapes = drive25v([x, H / 2, front], pitch - 0.8, h);
      b.slot('25', 'bays', shapes, [shapes[0]!], [x, H / 2 + h / 2 - 4, front + 0.3]);
    }
  } else {
    const perRow = Math.ceil(bays / 2);
    const bayW = 74;
    const pitch = bayW + 3;
    const bayH = 17.5;
    for (let i = 0; i < bays; i++) {
      const r = Math.floor(i / perRow);
      const x = -((perRow - 1) * pitch) / 2 + 10 + (i % perRow) * pitch;
      const y = 3 + bayH * (r + 0.5) + 1.5;
      const shapes = drive25([x, y, front], bayW, bayH - 0.5);
      b.slot('25', 'bays', shapes, [shapes[0]!], [x + bayW / 2 - 6, y + bayH / 2 - 3.5, front + 0.3]);
    }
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

  // CPUs between DIMM banks; the DIMM pitch tightens on 32-slot boards.
  const sockets = lay.sockets;
  const dimms = count('ram', 24);
  const perSide = Math.max(1, Math.floor(dimms / (2 * sockets)));
  const dimmLen = 133;
  const dimmH = Math.min(31, H - 8);
  const cpuZ = boardFront - 20 - dimmLen / 2;
  const sinkW = 90;
  const dimmPitch = Math.min(7.6, (W - 20 - sockets * sinkW - 60) / (2 * sockets * perSide));
  const bankW = perSide * dimmPitch;
  const cpuX = sockets === 2 ? [-(sinkW / 2 + bankW + 12), sinkW / 2 + bankW + 12] : [0];
  const ram: Shape[] = [];
  const cpu: Shape[] = [];
  const vrm: Shape[] = [];
  const installedTotal = brand?.ramModules ? Math.min(dimms, brand.ramModules) : dimms;
  let slotIdx = 0;
  for (const cx of cpuX) {
    cpu.push(rbox([cx, top + 1.5, cpuZ], [76, 3, 76], 'copper', 0.6), ...heatsink([cx, top + 3, cpuZ], sinkW, Math.min(form.sink, H - 10), 110, 22));
    // Motherboard VRM chokes and solid capacitors behind each socket.
    for (let v = 0; v < 5; v++) {
      const vx = cx - 32 + v * 16;
      vrm.push(rbox([vx, top + 3, cpuZ + 66], [8, 6, 8], 'metalDark', 0.4));
      vrm.push(cyl([vx, top + 3.5, cpuZ + 76], 3.2, 7, 'steel'));
    }
    for (const side of [-1, 1])
      for (let i = 0; i < perSide; i++) {
        const pos: V3 = [cx + side * (sinkW / 2 + 6 + i * dimmPitch), top, cpuZ];
        ram.push(...(slotIdx < installedTotal ? dimm(pos, dimmLen, dimmH) : emptyDimmSlot(pos, dimmLen)));
        slotIdx++;
      }
  }
  b.part(null, vrm);
  b.part('cpu', cpu);
  if (has('ram')) b.part('ram', ram);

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
  if (has('nic')) {
    b.part('nic', [box([nicX + 5, top + 10, rear + 55], [80, 1.6, 100], 'pcb'), ...times(ports, (i) => rj45([nicX - 30 + i * 19.5, top + 20, rear], -1))]);
    for (let i = 0; i < ports; i++) b.led([nicX - 30 + i * 19.5 + 5, top + 25.5, rear - 0.3], 'nic', 'link');
  }

  if (has('pcie')) {
    const risers = key === 'rack1u' ? 2 : 3;
    const span = rightEdge - (nicX + 55);
    const rw = Math.min(100, span / risers - 6);
    const rh = Math.min(H - 8, key === 'rack1u' ? 32 : 76);
    const riserX = (i: number) => nicX + 55 + (span / risers) * (i + 0.5);
    // Reported cards fill the risers in order: a discrete GPU first, then NICs and HBAs. A
    // filled riser is drawn as its floor plate under the card, an empty one as a closed cage.
    const cards: (GpuProfile | CardProfile)[] = [...(brand?.gpu ? [brand.gpu] : []), ...(brand?.cards ?? []).filter((c) => c.addIn && c.form === 'pcie')].slice(0, risers);
    b.part(
      'pcie',
      times(risers, (i) => (cards[i] ? [box([riserX(i), top + 1, rear + 85], [rw, 2, 170], 'metalDark')] : [box([riserX(i), top + rh / 2, rear + 85], [rw, rh, 170], 'metalDark'), box([riserX(i), top + rh / 2, rear - 0.05], [rw * 0.8, rh * 0.7, 0.1], 'slot')])),
    );
    cards.forEach((c, i) => b.part('shroud' in c ? 'gpu' : cardPartId(c), riserCard(c, riserX(i), top + 2, rear, rw, rh - 2)));
  }
  const mgmt = (['idrac', 'ilo', 'bmc'] as const).find(has);
  if (mgmt) b.part(mgmt, box([nicX, top + 1, rear + 170], [14, 1.4, 14], 'package'), rj45([leftEdge + 4 + 8, top + 8, rear], -1));
  // Optional M.2 boot card (BOSS-style) flat on the board between the CPUs' DIMMs and the rear I/O.
  const bootZ = Math.max(rear + 215, cpuZ - dimmLen / 2 - 75);
  for (const dz of [-14, 14]) b.optionalSlot('m2', m2([0, top + 6.6, bootZ + dz]), 'boot', [box([0, top + 5.8, bootZ], [96, 1.6, 58], 'pcb'), ...[-40, 40].map((dx) => box([dx, top + 2.5, bootZ], [5, 5, 5], 'metalDark'))]);
  // The lid, for the X-Ray view.
  b.shell(box([0, H - 0.75, 0], [W, 1.5, D], 'chassis'));
  return b.build();
}
