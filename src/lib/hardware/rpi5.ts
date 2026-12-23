import { Builder, box, cyl, lettering, text, type AssemblyModel, type Mat, type Shape, type V3 } from './shapes';
import { m2 } from './kit';

/**
 * Raspberry Pi 5, from the published mechanical drawing. Board coordinates are millimetres from
 * the bottom-left corner seen from above with the GPIO header along the top edge: x along the
 * 85 mm side, y along the 56 mm side, h above the PCB's top face. The board sits on 3 mm
 * standoffs; the bottom edge (USB-C, micro-HDMI) faces +z, the USB/Ethernet edge faces +x.
 */

const L = 85;
const W = 56;
const PCB = 1.6;
const STANDOFF = 3;
const TOP = STANDOFF + PCB;

/** Board point → scene point. */
const at = (x: number, y: number, h: number): V3 => [x - L / 2, TOP + h, W / 2 - y];
/** A box resting on the board: centre (x, y), size w (x) × d (y) × height, raised by `lift`. */
const part = (x: number, y: number, w: number, d: number, height: number, m: Mat, lift = 0): Shape => box(at(x, y, lift + height / 2), [w, height, d], m);
const label = (x: number, y: number, w: number, value: string, size: number, rot: 0 | 90 = 0): Shape => text(at(x, y, 0.02), w, size * 1.4, value, size, 'silk', rot);

const HOLES: [number, number][] = [
  [3.5, 3.5],
  [61.5, 3.5],
  [3.5, 52.5],
  [61.5, 52.5],
];

function usbStack(y: number, insert: Mat): Shape[] {
  // Dual type-A stack: 17.4 deep (x) × 13.1 wide (y) × 15.6 high, overhanging the edge by 2 mm.
  const x = L + 2 - 17.4 / 2;
  const out: Shape[] = [part(x, y, 17.4, 13.1, 15.6, 'metal')];
  for (const lift of [2.6, 9.6]) {
    out.push(part(L + 2.05, y, 0.1, 12, 5.6, 'slot', lift));
    out.push(part(L + 2.1, y, 0.1, 10.5, 1.9, insert, lift + 1.8));
  }
  return out;
}

function gpioHeader(): Shape[] {
  // 2 × 20 at 2.54 mm pitch, centred at x = 32.5, rows at y = 51.23 and 53.77.
  const out: Shape[] = [part(32.5, 52.5, 50.8, 5.08, 2.5, 'plastic')];
  for (let i = 0; i < 20; i++)
    for (const y of [51.23, 53.77]) out.push(part(32.5 - 24.13 + i * 2.54, y, 0.64, 0.64, 8.5, 'gold'));
  return out;
}

function passives(): Shape[] {
  // A ring of 0402 / 0603 decoupling capacitors around the SoC and the PMIC, deterministic.
  const out: Shape[] = [];
  for (let i = 0; i < 9; i++) {
    out.push(part(23 + i * 2, 20.6, 1.0, 0.5, 0.5, i % 3 ? 'package' : 'metalDark'));
    out.push(part(23 + i * 2, 43.4, 1.0, 0.5, 0.5, i % 2 ? 'package' : 'metalDark'));
  }
  for (let i = 0; i < 6; i++) {
    out.push(part(42.4, 25 + i * 2.2, 0.5, 1.0, 0.5, 'package'));
    out.push(part(8.4 + i * 1.6, 19.6, 1.6, 0.8, 0.6, i % 2 ? 'metalDark' : 'package'));
  }
  // Inductors next to the PMIC.
  out.push(part(18.6, 12.5, 3.2, 3.2, 1.6, 'metalDark'), part(18.6, 16.6, 3.2, 3.2, 1.6, 'metalDark'));
  return out;
}

export function rpi5Assembly(): AssemblyModel {
  const b = new Builder();

  // Structure: PCB, standoffs, edge plating, silkscreen.
  b.part(null, box([0, STANDOFF + PCB / 2, 0], [L, PCB, W], 'pcb'));
  b.part(null, HOLES.map(([x, y]) => cyl([x - L / 2, STANDOFF / 2, W / 2 - y], 2.5, STANDOFF, 'gold')));
  b.part(null, [
    label(31, 15.5, 26, 'Raspberry Pi 5', 3.2),
    label(31, 11.2, 30, '© Raspberry Pi Ltd 2023', 1.5),
    label(25.8, 8.4, 8, 'HDMI0', 1.3),
    label(39.2, 8.4, 8, 'HDMI1', 1.3),
    label(7.6, 28, 9, 'PCIe', 1.3, 90),
    label(64, 48.8, 6, 'FAN', 1.3),
    label(47.2, 19.4, 10, 'CAM/DISP 0', 1.0),
    label(53.6, 21.4, 10, 'CAM/DISP 1', 1.0),
    label(32.5, 3.6, 6, 'UART', 1.1),
  ]);
  b.part(null, passives());
  b.part(null, part(32.5, 3, 4.5, 3.5, 3, 'plasticLight')); // 3-pin JST UART debug header

  // Parts.
  b.part('holes', HOLES.flatMap(([x, y]) => [cyl(at(x, y, 0.01), 3, 0.04, 'gold'), cyl(at(x, y, 0.02), 1.35, 0.06, 'slot')]));
  b.part('soc', part(31, 32, 19, 19, 1.0, 'pcb'), part(31, 32, 15.6, 15.6, 1.4, 'metal', 1.0), lettering(at(31, 32, 2.42), 13, 5, 'BCM2712', 1.8, { font: 'mono', m: 'plastic' }));
  b.part('ram', part(14.5, 31, 11, 14, 1.0, 'package'));
  b.part('rp1', part(55, 32, 7, 7, 0.9, 'package'), label(55, 32, 6, 'RP1', 1.4));
  b.part('pmic', part(13, 15, 6.5, 6.5, 0.9, 'package'));
  b.part('wifi', part(12.5, 45, 10, 8.5, 1.3, 'metal'));
  b.part('eth', part(L + 2.5 - 21.5 / 2, 10.2, 21.5, 16, 13.5, 'metal'), part(L + 2.55, 10.2, 0.1, 12, 9, 'slot', 1.5), part(60, 14, 7, 7, 0.9, 'package'));
  b.part('usb3', usbStack(29.1, 'usb3'));
  b.part('usb2', usbStack(47, 'plastic'));
  b.part('usbc', part(11.2, 2.75, 9, 7.5, 3.3, 'metal'), part(11.2, -1.02, 7, 0.1, 1.6, 'slot', 0.85));
  b.part('hdmi', [25.8, 39.2].flatMap((x) => [part(x, 2.25, 7.5, 6.5, 3.3, 'metal'), part(x, -1.02, 5.6, 0.1, 1.6, 'slot', 0.85)]));
  b.part('mipi', [47.2, 53.6].flatMap((x) => [part(x, 10, 3.6, 14.5, 1.2, 'plasticLight'), part(x + 0.9, 10, 1.2, 13.8, 0.5, 'plastic', 1.2)]));
  b.part('pcie', part(2.8, 28, 4.6, 13.5, 1.2, 'plasticLight'), part(3.4, 28, 1.6, 12.8, 0.5, 'plastic', 1.2));
  b.part('gpio', gpioHeader());
  b.part('fan', part(64, 51.6, 5.6, 3.1, 4.2, 'plasticLight'));
  b.part('sd', box(at(6.5, 28, -PCB - 0.7), [15, 1.4, 12], 'metal'));
  // The card's visible tail; an empty slot shows only the socket.
  b.slot('sd', 'sd', [box(at(-1.8, 28, -PCB - 0.7), [1.6, 1.0, 11], 'plastic')]);
  nvmeBase(b);

  // Activity (green) and power (red on a real board; status-coloured here) LEDs by the SD edge.
  b.led(at(1.6, 39, 0.4), 'pmic', 'power').led(at(1.6, 41.6, 0.4), 'sd', 'activity');
  // Link / activity LEDs on the Ethernet jack face.
  b.led([L / 2 + 2.6, TOP + 11.6, W / 2 - 4.6], 'eth', 'link').led([L / 2 + 2.6, TOP + 11.6, W / 2 - 15.8], 'eth', 'activity');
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
  const carrier: Shape[] = [
    box([0, pcbY, 0], [L, PCB, W], 'pcb'),
    ...HOLES.flatMap(([x, y]) => [cyl([x - L / 2, STANDOFF / 2, W / 2 - y], 2.5, STANDOFF, 'gold'), cyl([x - L / 2, TOP + (BASE_LIFT - TOP) / 2, W / 2 - y], 2.5, BASE_LIFT - TOP, 'gold')]),
    box([-L / 2 - 3.5, TOP + (BASE_LIFT + PCB + 1.4) / 2, 0], [0.3, BASE_LIFT + PCB + 1.4, 12], 'cable'),
    box([-L / 2 - 0.5, BASE_LIFT + TOP + 1.9, 0], [6, 0.3, 12], 'cable'),
    box([-L / 2 - 2.0, TOP + 0.15, 0], [3, 0.3, 12], 'cable'),
  ];
  b.optionalSlot('m2', m2([4, TOP, 0]), 'nvme-base', carrier, BASE_LIFT);
}
