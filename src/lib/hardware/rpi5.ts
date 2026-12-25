import { Builder, box, cyl, lettering, rbox, text, type AssemblyModel, type Mat, type Shape, type V3 } from './shapes';
import { m2 } from './kit';

/**
 * Raspberry Pi 5, laid out from Raspberry Pi Ltd's mechanical drawing (RP-008347-DS, 2023):
 * outline, holes, connector centres and heights as dimensioned there, and the outlines the
 * drawing shows for the SoC, RAM, RP1, PMIC, Ethernet PHY, wireless module, inductors, power
 * button and small connectors. Board coordinates are millimetres from the bottom-left corner
 * seen from above with the GPIO header along the top edge: x along the 85 mm side, y along the
 * 56 mm side, h above the PCB's top face. The board sits on 3 mm standoffs; the bottom edge
 * (USB-C, micro-HDMI) faces +z, the USB / Ethernet edge faces +x.
 */

const L = 85;
const W = 56;
const PCB = 1.6;
const STANDOFF = 3;
const TOP = STANDOFF + PCB;
const CORNER = 3;

/** Board point → scene point. */
const at = (x: number, y: number, h: number): V3 => [x - L / 2, TOP + h, W / 2 - y];
/** A box resting on the board: centre (x, y), size w (x) × d (y) × height, raised by `lift`. */
const part = (x: number, y: number, w: number, d: number, height: number, m: Mat, lift = 0): Shape => box(at(x, y, lift + height / 2), [w, height, d], m);
/** The same with bevelled edges (radius r), optionally turned (radians). */
const hero = (x: number, y: number, w: number, d: number, height: number, m: Mat, r: number, lift = 0, ry = 0): Shape => rbox(at(x, y, lift + height / 2), [w, height, d], m, r, ry);
const label = (x: number, y: number, w: number, value: string, size: number, rot: 0 | 90 = 0): Shape => text(at(x, y, 0.02), w, size * 1.4, value, size, 'silk', rot);

/** M2.5 holes, 58 × 49 mm pattern, 3.5 mm in from the left and bottom edges. */
const HOLES: [number, number][] = [
  [3.5, 3.5],
  [61.5, 3.5],
  [3.5, 52.5],
  [61.5, 52.5],
];
/** Push-pin holes of the Active Cooler (drawn as plated holes, diagonal to each other). */
const COOLER_HOLES: [number, number][] = [
  [3.6, 9.5],
  [60.3, 46.9],
];

/** The PCB with 3 mm radius corners: two crossed slabs and four corner discs. */
function pcb(y: number): Shape[] {
  const c = (x: number, z: number) => cyl([x, y, z], CORNER, PCB, 'pcb');
  return [box([0, y, 0], [L - 2 * CORNER, PCB, W], 'pcb'), box([0, y, 0], [L, PCB, W - 2 * CORNER], 'pcb'), c(-L / 2 + CORNER, -W / 2 + CORNER), c(L / 2 - CORNER, -W / 2 + CORNER), c(-L / 2 + CORNER, W / 2 - CORNER), c(L / 2 - CORNER, W / 2 - CORNER)];
}

/** Dual USB type-A stack on the right edge: 17.3 deep (x), 14.2 wide (y), 16 high, 3 mm overhang. */
function usbStack(y: number, insert: Mat): Shape[] {
  const x = L + 3 - 17.3 / 2;
  const out: Shape[] = [hero(x, y, 17.3, 14.2, 16, 'steel', 0.6)];
  for (const lift of [2.4, 9.6]) {
    out.push(part(L + 3.05, y, 0.1, 12.4, 5.4, 'slot', lift));
    out.push(part(L + 3.1, y, 0.1, 10.6, 1.9, insert, lift + 1.7));
    // Retention dimples on the shell above each port.
    out.push(part(L + 2.9, y - 4, 0.4, 1.4, 0.8, 'metalDark', lift + 5.9), part(L + 2.9, y + 4, 0.4, 1.4, 0.8, 'metalDark', lift + 5.9));
  }
  return out;
}

function gpioHeader(): Shape[] {
  // 2 × 20 at 2.54 mm pitch, centred at x = 32.5, rows at y = 51.23 and 53.77; pin 1 bottom left.
  const out: Shape[] = [hero(32.5, 52.5, 50.8, 5.08, 2.5, 'plastic', 0.3)];
  for (let i = 0; i < 20; i++)
    for (const y of [51.23, 53.77]) out.push(part(32.5 - 24.13 + i * 2.54, y, 0.64, 0.64, 8.5, 'gold'));
  return out;
}

/** Two 4-lane MIPI connectors between HDMI1 and Ethernet, long side across the board. */
function mipi(x: number): Shape[] {
  return [hero(x, 8.3, 3.0, 15.6, 1.3, 'plasticLight', 0.2), part(x + 0.7, 8.3, 1.4, 14.8, 0.5, 'plastic', 1.3), part(x - 0.9, 8.3, 0.6, 13.6, 0.12, 'gold', 1.3)];
}

function passives(): Shape[] {
  const out: Shape[] = [];
  // Inductors of the PMIC's buck converters, above it: two pairs.
  for (const x of [6.5, 9.0, 13.3, 15.7]) out.push(hero(x, 21.9, 2.0, 2.8, 1.4, 'metalDark', 0.2));
  // Small parts the drawing shows around the PMIC and below it.
  for (const [x, y] of [[5.1, 17.0], [5.1, 14.0], [17.0, 17.0], [17.0, 14.0]] as const) out.push(part(x, y, 1.9, 1.1, 0.6, 'package'));
  for (const x of [8.3, 11.7, 14.1]) out.push(part(x, 9.4, 1.0, 1.8, 0.6, 'package'));
  out.push(part(42.8, 11.1, 2.0, 2.9, 0.8, 'package'), part(55.9, 47.7, 1.8, 2.8, 0.8, 'package'), part(67.4, 44.0, 4.4, 7.3, 0.9, 'package'));
  // A ring of 0402 decoupling capacitors round the SoC, deterministic.
  for (let i = 0; i < 9; i++) {
    out.push(part(25.5 + i * 1.8, 13.3, 1.0, 0.5, 0.5, i % 3 ? 'copper' : 'metalDark'));
    out.push(part(23.7, 15.5 + i * 1.8, 0.5, 1.0, 0.5, i % 2 ? 'copper' : 'package'));
    out.push(part(42.3, 15.5 + i * 1.8, 0.5, 1.0, 0.5, i % 2 ? 'package' : 'copper'));
  }
  // SMD capacitor banks around RP1 and Ethernet PHY + stainless crystal oscillator cans.
  for (let i = 0; i < 5; i++) {
    out.push(part(53.0 + i * 2.4, 27.6, 1.1, 0.55, 0.45, i % 2 ? 'copper' : 'package'));
    out.push(part(53.0 + i * 2.4, 42.2, 1.1, 0.55, 0.45, i % 2 ? 'package' : 'copper'));
  }
  out.push(hero(49.5, 34.9, 3.2, 2.5, 0.8, 'steel', 0.15));
  out.push(hero(69.8, 22.8, 3.2, 2.5, 0.8, 'steel', 0.15));
  return out;
}

export function rpi5Assembly(): AssemblyModel {
  const b = new Builder();

  // Structure: PCB, standoffs, silkscreen, small connectors without a part of their own.
  // Silkscreen sits on the PCB, so it is part of the same entry.
  b.part(null, pcb(STANDOFF + PCB / 2), [
    label(31, 11.2, 22, 'Raspberry Pi 5', 2.4),
    label(31, 8.1, 22, '© Raspberry Pi Ltd 2023', 1.1),
    label(48.65, 17.2, 5, 'CAM/DISP 0', 0.8),
    label(54.85, 17.2, 5, 'CAM/DISP 1', 0.8),
    label(5.8, 30.6, 8, 'PCIe', 1.0, 90),
    label(63.2, 52.1, 5, 'FAN', 0.9, 90),
    label(32.2, 6.4, 5, 'UART', 0.9),
    label(18.9, 7.2, 4, 'BAT', 0.9),
    label(61.35, 13.0, 4, 'PoE', 0.9),
    label(3.0, 22.3, 4, 'PWR', 0.8),
    // Pin 1 of the GPIO header: square pad marker.
    part(8.37, 49.3, 1.2, 0.3, 0.02, 'silk'),
  ]);
  b.part(null, HOLES.map(([x, y]) => cyl([x - L / 2, STANDOFF / 2, W / 2 - y], 2.5, STANDOFF, 'gold')));
  b.part(null, COOLER_HOLES.flatMap(([x, y]) => [cyl(at(x, y, 0.01), 2.0, 0.04, 'gold'), cyl(at(x, y, 0.02), 1.3, 0.06, 'slot')]));
  b.part(null, passives());
  // Power button on the left edge (plunger 0.45 mm proud of the edge), 4.1 mm tall.
  b.part(null, hero(1.55, 18.5, 2.7, 4.4, 3.2, 'steel', 0.3), hero(-0.1, 18.5, 0.7, 2.6, 1.6, 'plastic', 0.15, 0.9));
  // RTC battery connector J5 (2-pin JST-SH) between USB-C and HDMI0; UART (3-pin) between the HDMIs.
  b.part(null, hero(18.9, 4.7, 4.2, 3.2, 2.9, 'plasticLight', 0.2), part(18.9, 3.4, 3.2, 0.3, 1.6, 'slot', 0.8));
  b.part(null, hero(32.2, 3.8, 5.4, 3.2, 4.4, 'plasticLight', 0.2), part(32.2, 2.3, 4.4, 0.3, 2.4, 'slot', 1.2));
  // PoE+ header: 2 × 2 pins on a plastic base, between the MIPI connectors and the Ethernet jack.
  b.part(null, hero(61.35, 9.4, 5.1, 5.1, 2.5, 'plastic', 0.3), ...[60.1, 62.6].flatMap((x) => [8.15, 10.65].map((y) => part(x, y, 0.64, 0.64, 8.0, 'gold'))));

  // Parts.
  b.part('holes', HOLES.flatMap(([x, y]) => [cyl(at(x, y, 0.01), 3, 0.04, 'gold'), cyl(at(x, y, 0.02), 1.35, 0.06, 'slot')]));
  // BCM2712: substrate, nickel-plated lid with a raised band between the two drawn ridges.
  b.part('soc', part(33.0, 22.7, 17, 17.2, 0.7, 'pcb'), hero(33.0, 22.7, 16.2, 16.4, 0.6, 'steel', 0.3, 0.7), hero(33.0, 22.8, 16.2, 11.0, 0.35, 'steel', 0.15, 1.3), lettering(at(33.0, 22.8, 1.67), 12, 5, 'BCM2712', 1.6, { font: 'mono', m: 'plastic' }));
  b.part('ram', hero(33.1, 39.0, 14.7, 10.1, 1.0, 'package', 0.15), lettering(at(33.1, 39.0, 1.02), 11, 4, 'LPDDR4X', 1.2, { font: 'mono', m: 'silk' }));
  b.part('rp1', hero(58.3, 34.9, 12, 12, 1.0, 'package', 0.15), lettering(at(58.3, 34.9, 1.02), 8, 4, 'RP1', 2.0, { font: 'mono', m: 'silk' }));
  b.part('pmic', hero(11.1, 15.1, 6, 6, 0.9, 'package', 0.1));
  b.part('wifi', hero(12.4, 42.3, 10.5, 13.2, 1.5, 'steel', 0.4));
  // Ethernet: 8P8C jack, 3 mm past the edge, 13.5 high; the PHY beside it is turned 45°.
  b.part(
    'eth',
    hero(L + 2.9 - 21.3 / 2, 10.05, 21.3, 16.1, 13.5, 'steel', 0.6),
    part(L + 2.95, 9.6, 0.1, 11.8, 7.6, 'slot', 1.6),
    part(L + 2.95, 9.6, 0.1, 4.0, 1.6, 'slot', 9.2),
    hero(63.8, 23.5, 6, 6, 0.8, 'package', 0.1, 0, Math.PI / 4),
  );
  b.part('usb3', usbStack(29.1, 'usb3'));
  b.part('usb2', usbStack(47.1, 'plastic'));
  // USB-C: a stadium-shaped shell 8.9 wide, 3.2 high, 1.1 mm proud of the bottom edge.
  b.part('usbc', hero(11.2, 2.45, 8.9, 7.1, 3.2, 'steel', 1.5), hero(11.2, -1.15, 7.0, 0.1, 1.5, 'slot', 0.7, 0.85));
  b.part('hdmi', [25.8, 39.2].flatMap((x) => [hero(x, 2.1, 6.6, 7.6, 3.4, 'steel', 0.5), hero(x, -1.72, 5.4, 0.1, 1.7, 'slot', 0.4, 0.85)]));
  b.part('mipi', [48.65, 54.85].flatMap(mipi));
  b.part('pcie', hero(2.6, 30.6, 3.2, 10.2, 1.3, 'plasticLight', 0.2), part(3.4, 30.6, 1.6, 9.6, 0.5, 'plastic', 1.3));
  b.part('gpio', gpioHeader());
  b.part('fan', hero(66.55, 52.05, 3.3, 5.9, 2.9, 'plasticLight', 0.2), part(65.4, 52.05, 0.3, 4.6, 1.8, 'slot', 0.7));
  // microSD socket under the left edge; the card's tail is the visible slot part.
  b.part('sd', box(at(7.0, 28.0, -PCB - 0.7), [14, 1.4, 12], 'steel'));
  b.slot('sd', 'sd', [box(at(-1.0, 28.0, -PCB - 0.7), [2.0, 1.0, 11], 'plastic')]);
  nvmeBase(b);

  // Power (status-coloured here; red on a real board) and activity LEDs at the left edge.
  b.led(at(0.8, 12.4, 0.5), 'pmic', 'power').led(at(0.8, 13.9, 0.5), 'sd', 'activity');
  // Link / activity LEDs on the Ethernet jack face.
  b.led([L / 2 + 3.0, TOP + 11.9, W / 2 - 4.0], 'eth', 'link').led([L / 2 + 3.0, TOP + 11.9, W / 2 - 15.4], 'eth', 'activity');
  return b.build();
}

/**
 * Optional NVMe base under the board (Pimoroni NVMe Base style): an 85 × 56 carrier on its own
 * standoffs with an M.2 2280 socket, joined to the PCIe connector by a flat cable round the left
 * edge. Drawn only when the host reports an NVMe drive; the Pi then sits 12 mm higher.
 */
const BASE_LIFT = 12;
function nvmeBase(b: Builder) {
  const pcbY = STANDOFF + PCB / 2;
  const cable = W / 2 - 30.6;
  const carrier: Shape[] = [
    ...pcb(pcbY),
    ...HOLES.flatMap(([x, y]) => [cyl([x - L / 2, STANDOFF / 2, W / 2 - y], 2.5, STANDOFF, 'gold'), cyl([x - L / 2, TOP + (BASE_LIFT - TOP) / 2, W / 2 - y], 2.5, BASE_LIFT - TOP, 'gold')]),
    box([-L / 2 - 3.5, TOP + (BASE_LIFT + PCB + 1.4) / 2, cable], [0.3, BASE_LIFT + PCB + 1.4, 10], 'cable'),
    box([-L / 2 - 0.5, BASE_LIFT + TOP + 1.9, cable], [6, 0.3, 10], 'cable'),
    box([-L / 2 - 2.0, TOP + 0.15, cable], [3, 0.3, 10], 'cable'),
  ];
  b.optionalSlot('m2', m2([4, TOP, 0]), 'nvme-base', carrier, BASE_LIFT);
}
