import { PI_PINOUT, type BoardLayout, type Comp, type HardwareProfile, type PartDef } from '../profile';
import type { Mat } from '../shapes';

/**
 * Single-board computers. Board layouts follow each board's published mechanical drawing (board
 * size, mounting holes, edge connectors); component positions are close approximations.
 * Coordinates: see `Comp` (x along the long side from the first hole's corner, y towards the
 * header edge). y = 0 is the edge that faces the camera.
 */

const c = (x: number, y: number, w: number, d: number, h: number, m: Mat, more: Partial<Comp> = {}): Comp => ({ x, y, w, d, h, m, ...more });

/** Dual USB-A stack at the +x edge, overhanging by 2 mm; `insert` colours the tongues (USB 3 blue). */
const usbStack = (L: number, y: number, insert: Mat | null): Comp[] => [
  c(L + 2 - 8.7, y, 17.4, 13.1, 15.6, 'metal'),
  ...(insert ? [2.6 + 1.8, 9.6 + 1.8].map((lift) => c(L + 2.05, y, 0.1, 10.5, 1.9, insert, { lift })) : []),
];
/** Single USB-A at the +x edge. */
const usbSingle = (L: number, y: number, insert: Mat | null): Comp[] => [c(L + 2 - 7, y, 14, 14, 7, 'metal'), ...(insert ? [c(L + 2.05, y, 0.1, 10.5, 1.9, insert, { lift: 2.6 })] : [])];
/** RJ45 jack at the +x edge (opening outwards), overhanging by 2.5 mm. */
const ethX = (L: number, y: number): Comp => c(L + 2.5 - 10.75, y, 21.5, 16, 13.5, 'metal');
/** RJ45 jack at the y = 0 edge, opening towards the camera. */
const ethY = (x: number): Comp => c(x, 10.75 - 2.5, 16, 21.5, 13.5, 'metal');
const usbStackY = (x: number): Comp => c(x, 8.7 - 2, 13.1, 17.4, 15.6, 'metal');
const hdmiFull = (x: number): Comp => c(x, 5, 15, 11, 6.2, 'metal');
const hdmiMicro = (x: number): Comp => c(x, 2.25, 7.5, 6.5, 3.3, 'metal');
const usbC = (x: number): Comp => c(x, 2.75, 9, 7.5, 3.3, 'metal');
const microUsb = (x: number): Comp => c(x, 2.5, 8, 6, 3, 'metal');
const barrel = (x: number): Comp => c(x, 6, 9, 13, 11, 'plastic');
/** SoC package with a nickel heatspreader on top. */
const socLid = (x: number, y: number, s: number): Comp[] => [c(x, y, s + 2, s + 2, 1.2, 'pcb'), c(x, y, s, s, 1.0, 'metal', { lift: 1.2 })];
/** Bare flip-chip package. */
const socBare = (x: number, y: number, s: number): Comp[] => [c(x, y, s, s, 1.2, 'package')];

const corners = (L: number, W: number, inset: number): [number, number][] => [
  [inset, inset],
  [L - inset, inset],
  [inset, W - inset],
  [L - inset, W - inset],
];
/** The Raspberry Pi B-format hole pattern (58 × 49). */
const PI_HOLES: [number, number][] = [
  [3.5, 3.5],
  [61.5, 3.5],
  [3.5, 52.5],
  [61.5, 52.5],
];

const L4 = 85;

/** Raspberry Pi 4 Model B (85 × 56), also the generic board layout. */
export const PI4_LAYOUT: BoardLayout = {
  kind: 'board',
  L: L4,
  W: 56,
  holes: PI_HOLES,
  comps: {
    _audio: [c(53.5, 3.5, 7, 12.5, 6, 'plastic')],
    soc: socLid(29, 32, 12),
    ram: [c(46, 32, 10, 15, 1.0, 'package')],
    eth: [ethX(L4, 45.75)],
    usb2: usbStack(L4, 9, null),
    usb3: usbStack(L4, 27, 'usb3'),
    hdmi: [hdmiMicro(26), hdmiMicro(39.5)],
    power: [c(11.2, 2.75, 9, 7.5, 3.3, 'metal')],
  },
  header: { part: 'gpio', x: 32.5, y: 52.5, perRow: 20, rows: 2 },
  sd: { part: 'sd', x: 6.5, y: 28, edge: 'left' },
  label: { x: 31, y: 14, w: 30 },
  leds: [
    { part: 'soc', x: 1.6, y: 40, role: 'power' },
    { part: 'sd', x: 1.6, y: 42.6, role: 'activity' },
  ],
};

const PI3_LAYOUT: BoardLayout = {
  ...PI4_LAYOUT,
  comps: {
    _audio: [c(53.5, 3.5, 7, 12.5, 6, 'plastic')],
    soc: socLid(26, 32, 12),
    ram: [c(26, 32, 12, 12, 1.2, 'package', { under: true })],
    eth: [ethX(L4, 10.25), c(59, 31, 9, 9, 1.0, 'package')],
    usb2: [...usbStack(L4, 29, null), ...usbStack(L4, 47, null)],
    wifi: [c(10, 41, 11, 10, 1.6, 'metal')],
    hdmi: [hdmiFull(32)],
    power: [microUsb(10.6)],
  },
  label: { x: 44, y: 18, w: 24 },
};

const ZERO_LAYOUT: BoardLayout = {
  kind: 'board',
  L: 65,
  W: 30,
  holes: corners(65, 30, 3.5),
  comps: {
    soc: [c(30, 15, 16, 12, 1.4, 'metal')],
    wifi: [c(46, 22, 8, 3, 0.05, 'gold')],
    hdmi: [c(12.4, 2.5, 11.2, 7.5, 3.2, 'metal')],
    usb: [microUsb(41.4)],
    power: [microUsb(54)],
    csi: [c(63, 15, 4, 17, 1.2, 'plastic')],
  },
  header: { part: 'gpio', x: 32.5, y: 26.5, perRow: 20, rows: 2, pads: true },
  sd: { part: 'sd', x: 7, y: 16, edge: 'left' },
  label: { x: 46, y: 14, w: 14 },
  leds: [{ part: 'soc', x: 58, y: 9, role: 'power' }],
};

const L_OPI = 100;
const OPI5_LAYOUT: BoardLayout = {
  kind: 'board',
  L: L_OPI,
  W: 62,
  holes: corners(L_OPI, 62, 3.5),
  comps: {
    _audio: [c(62, 5, 7, 12, 6, 'plastic')],
    soc: socBare(40, 33, 17),
    ram: [c(60, 25, 10, 14, 1.0, 'package'), c(60, 40, 10, 14, 1.0, 'package')],
    eth: [ethX(L_OPI, 50)],
    usb2: usbStack(L_OPI, 31, null),
    usb3: usbSingle(L_OPI, 13, 'usb3'),
    hdmi: [hdmiFull(44)],
    usbc: [usbC(26)],
    power: [usbC(12)],
  },
  header: { part: 'gpio', x: 40, y: 58.5, perRow: 13, rows: 2 },
  m2: [{ part: 'nvme', x: 50, y: 30, along: 'x', under: true, len: 42 }],
  sd: { part: 'sd', x: 6.5, y: 44, edge: 'left' },
  label: { x: 18, y: 22, w: 22 },
  leds: [{ part: 'soc', x: 2, y: 30, role: 'power' }],
};

const ROCK5B_LAYOUT: BoardLayout = {
  kind: 'board',
  L: 100,
  W: 72,
  holes: corners(100, 72, 3.5),
  comps: {
    soc: socBare(42, 40, 18),
    ram: [c(62, 32, 10, 14, 1.0, 'package'), c(62, 48, 10, 14, 1.0, 'package')],
    eth: [ethX(100, 62)],
    usb3: usbStack(100, 42, 'usb3'),
    usb2: usbStack(100, 24, null),
    hdmi: [hdmiFull(28), hdmiFull(46)],
    hdmiin: [c(64, 3, 8, 6, 3.4, 'metal')],
    power: [usbC(10)],
    fan: [c(52, 58, 6, 3, 5, 'plastic')],
  },
  header: { part: 'gpio', x: 40, y: 68.5, perRow: 20, rows: 2 },
  m2: [{ part: 'nvme', x: 50, y: 36, along: 'x', under: true, len: 80 }],
  sd: { part: 'sd', x: 6.5, y: 60, edge: 'left' },
  label: { x: 18, y: 26, w: 22 },
  leds: [{ part: 'soc', x: 2, y: 30, role: 'power' }],
};

const JETSON_LAYOUT: BoardLayout = {
  kind: 'board',
  L: 100,
  W: 79,
  holes: corners(100, 79, 4),
  comps: {
    // Module on its SO-DIMM style connector, heatsink with fins, fan on top.
    _conn: [c(45, 24, 60, 5, 5.9, 'plastic')],
    soc: [c(45, 40, 69.6, 45, 1, 'pcb', { lift: 6 }), c(45, 40, 60, 40, 3, 'metalDark', { lift: 7 }), ...Array.from({ length: 14 }, (_, i) => c(17 + i * 4.3, 40, 1.2, 40, 9, 'metal', { lift: 10 }))],
    fan: [c(45, 40, 44, 40, 1, 'fan', { lift: 19.2 }), c(45, 40, 14, 14, 1.2, 'plastic', { lift: 20.2 })],
    usb3: [...usbStack(100, 22, 'usb3'), ...usbStack(100, 40, 'usb3')],
    eth: [ethX(100, 60)],
    dp: [c(30, 4.5, 16, 9, 6, 'metal')],
    usbc: [usbC(50)],
    power: [barrel(10)],
  },
  header: { part: 'gpio', x: 45, y: 76, perRow: 20, rows: 2 },
  m2: [
    { part: 'nvme', x: 50, y: 30, along: 'x', under: true, len: 80 },
    { part: 'nvme', x: 40, y: 60, along: 'x', under: true, len: 30 },
  ],
  sd: { part: 'sd', x: 6.5, y: 52, edge: 'left' },
  leds: [{ part: 'soc', x: 70, y: 3, role: 'power' }],
};

const ODROID_LAYOUT: BoardLayout = {
  kind: 'board',
  L: 90,
  W: 90,
  holes: corners(90, 90, 4),
  comps: {
    power: [barrel(8)],
    hdmi: [hdmiFull(22)],
    eth: [ethY(41)],
    usb3: [usbStackY(60), usbStackY(76)],
    ram: [c(25, 40, 12, 10, 1.0, 'package'), c(25, 68, 12, 10, 1.0, 'package')],
    // SoC under a heatsink that covers the memory too (base plate above the packages).
    soc: [c(50, 54, 14, 14, 1.2, 'package'), c(50, 54, 6, 6, 0.4, 'metalDark', { lift: 1.2 }), c(45, 54, 80, 60, 3, 'metalDark', { lift: 1.6 }), ...Array.from({ length: 16 }, (_, i) => c(8 + i * 4.9, 54, 1.4, 58, 11, 'metalDark', { lift: 4.6 }))],
  },
  header: { part: 'gpio', x: 45, y: 87.5, perRow: 20, rows: 2 },
  sd: { part: 'sd', x: 6.5, y: 44, edge: 'left' },
  leds: [{ part: 'soc', x: 88, y: 20, role: 'power' }],
};

// ---------- profiles ----------

export const RPI5: HardwareProfile = {
  id: 'raspberry-pi-5',
  name: 'Raspberry Pi 5',
  vendor: 'Raspberry Pi',
  series: 'raspberry-pi',
  archetype: 'sbc',
  assembly: 'rpi5',
  parts: [
    { id: 'soc', kind: 'cpu', label: 'BCM2712 SoC', specs: [['CPU', '4× Arm Cortex-A76, 2.4 GHz'], ['GPU', 'VideoCore VII'], ['Process', '16 nm'], ['Cooling', 'Nickel-plated heatspreader']] },
    { id: 'ram', kind: 'ram', label: 'LPDDR4X SDRAM', specs: [['Type', 'LPDDR4X-4267'], ['Options', '2, 4, 8 or 16 GB']] },
    { id: 'rp1', kind: 'expansion', label: 'RP1 I/O controller', specs: [['Role', 'Southbridge: USB, Ethernet MAC, GPIO, MIPI'], ['Link', 'PCIe 2.0 ×4 to the SoC']] },
    { id: 'pmic', kind: 'power', label: 'DA9091 PMIC', specs: [['Vendor', 'Renesas'], ['Role', 'Power management, RTC'], ['Input', 'USB-C, 5 V up to 5 A (USB PD)']] },
    { id: 'usbc', kind: 'power', label: 'USB-C power input', specs: [['Input', '5 V, 5 A with USB PD'], ['At 3 A', 'USB ports limited to 600 mA total']] },
    { id: 'eth', kind: 'nic', label: 'Gigabit Ethernet', specs: [['Speed', '1 Gbit/s'], ['PHY', 'Broadcom BCM54213'], ['PoE', 'PoE+ with a separate HAT']] },
    { id: 'wifi', kind: 'nic', label: 'Wireless module', specs: [['Chip', 'Infineon CYW43455'], ['Wi-Fi', '802.11ac, 2.4 / 5 GHz'], ['Bluetooth', '5.0, BLE']] },
    { id: 'usb3', kind: 'expansion', label: 'USB 3.0 ports', count: 2, specs: [['Ports', '2'], ['Speed', '5 Gbit/s each, simultaneous']] },
    { id: 'usb2', kind: 'expansion', label: 'USB 2.0 ports', count: 2, specs: [['Ports', '2'], ['Speed', '480 Mbit/s']] },
    { id: 'hdmi', kind: 'expansion', label: 'Micro-HDMI', count: 2, specs: [['Ports', '2'], ['Output', '4Kp60 each, HDR']] },
    { id: 'pcie', kind: 'expansion', label: 'PCIe connector', specs: [['Interface', 'PCIe 2.0 ×1 (FFC)'], ['Use', 'M.2 NVMe HATs, accelerators']] },
    { id: 'gpio', kind: 'expansion', label: '40-pin GPIO header', pinout: PI_PINOUT, specs: [['Pins', '40 (2.54 mm)'], ['Logic', '3.3 V'], ['Buses', 'I²C, SPI, UART, PWM']] },
    { id: 'fan', kind: 'cooling', label: 'Fan header', specs: [['Connector', '4-pin JST, PWM'], ['Use', 'Active Cooler or case fan']] },
    { id: 'sd', kind: 'storage', label: 'microSD slot', specs: [['Mode', 'SDR104 (UHS-I)']] },
    { id: 'mipi', kind: 'expansion', label: 'MIPI camera / display', count: 2, specs: [['Connectors', '2 × 4-lane, camera or display']] },
    { id: 'holes', kind: 'mechanical', label: 'Mounting holes', count: 4, specs: [['Holes', '4 × M2.5'], ['Pattern', '58 × 49 mm'], ['Board', '85 × 56 mm']] },
  ],
};

const gpio40 = (logic = '3.3 V'): PartDef => ({ id: 'gpio', kind: 'expansion', label: '40-pin GPIO header', pinout: PI_PINOUT, specs: [['Pins', '40 (2.54 mm)'], ['Logic', logic]] });
const sdSlot = (note = 'Boot and storage'): PartDef => ({ id: 'sd', kind: 'storage', label: 'microSD slot', specs: [['Use', note]] });

export const RPI4: HardwareProfile = {
  ...RPI5,
  id: 'raspberry-pi-4',
  name: 'Raspberry Pi 4 Model B',
  assembly: 'rpi4',
  layout: PI4_LAYOUT,
  parts: [
    { id: 'soc', kind: 'cpu', label: 'BCM2711 SoC', specs: [['CPU', '4× Arm Cortex-A72, 1.5–1.8 GHz'], ['GPU', 'VideoCore VI']] },
    { id: 'ram', kind: 'ram', label: 'LPDDR4 SDRAM', specs: [['Type', 'LPDDR4-3200'], ['Options', '1, 2, 4 or 8 GB']] },
    { id: 'eth', kind: 'nic', label: 'Gigabit Ethernet', specs: [['Speed', '1 Gbit/s']] },
    { id: 'usb3', kind: 'expansion', label: 'USB 3.0 ports', count: 2, specs: [['Ports', '2']] },
    { id: 'usb2', kind: 'expansion', label: 'USB 2.0 ports', count: 2, specs: [['Ports', '2']] },
    { id: 'hdmi', kind: 'expansion', label: 'Micro-HDMI', count: 2, specs: [['Ports', '2'], ['Output', 'up to 4Kp60']] },
    gpio40(),
    { id: 'power', kind: 'power', label: 'USB-C power', specs: [['Input', '5 V, 3 A']] },
    sdSlot(),
  ],
};

const RPI3BPLUS: HardwareProfile = {
  ...RPI4,
  id: 'raspberry-pi-3b-plus',
  name: 'Raspberry Pi 3 Model B+',
  assembly: 'board',
  layout: PI3_LAYOUT,
  parts: [
    { id: 'soc', kind: 'cpu', label: 'BCM2837B0 SoC', specs: [['CPU', '4× Arm Cortex-A53, 1.4 GHz'], ['GPU', 'VideoCore IV'], ['Cooling', 'Metal heatspreader']] },
    { id: 'ram', kind: 'ram', label: 'LPDDR2 SDRAM', specs: [['Size', '1 GB'], ['Placement', 'Underside of the board']] },
    { id: 'eth', kind: 'nic', label: 'Gigabit Ethernet', specs: [['Controller', 'Microchip LAN7515 (over USB 2.0)'], ['Throughput', 'About 300 Mbit/s'], ['PoE', 'With a PoE HAT']] },
    { id: 'wifi', kind: 'nic', label: 'Wireless module', specs: [['Chip', 'Cypress CYW43455'], ['Wi-Fi', '802.11ac, 2.4 / 5 GHz'], ['Bluetooth', '4.2, BLE']] },
    { id: 'usb2', kind: 'expansion', label: 'USB 2.0 ports', count: 4, specs: [['Ports', '4']] },
    { id: 'hdmi', kind: 'expansion', label: 'HDMI', specs: [['Port', 'Full-size HDMI'], ['Output', 'up to 1080p60']] },
    gpio40(),
    { id: 'power', kind: 'power', label: 'Micro-USB power', specs: [['Input', '5 V, 2.5 A']] },
    sdSlot(),
  ],
};

const RPI_ZERO2W: HardwareProfile = {
  ...RPI4,
  id: 'raspberry-pi-zero-2-w',
  name: 'Raspberry Pi Zero 2 W',
  assembly: 'board',
  layout: ZERO_LAYOUT,
  parts: [
    { id: 'soc', kind: 'cpu', label: 'RP3A0 system in package', specs: [['CPU', '4× Arm Cortex-A53, 1 GHz'], ['Memory', '512 MB LPDDR2, in the package'], ['GPU', 'VideoCore IV'], ['Shield', 'Metal can']] },
    { id: 'wifi', kind: 'nic', label: 'Wireless', specs: [['Wi-Fi', '802.11 b/g/n, 2.4 GHz'], ['Bluetooth', '4.2, BLE'], ['Antenna', 'On the PCB']] },
    { id: 'hdmi', kind: 'expansion', label: 'Mini-HDMI', specs: [['Output', 'up to 1080p60']] },
    { id: 'usb', kind: 'expansion', label: 'Micro-USB OTG', specs: [['Speed', 'USB 2.0, 480 Mbit/s']] },
    { id: 'power', kind: 'power', label: 'Micro-USB power', specs: [['Input', '5 V, 2.5 A']] },
    { id: 'csi', kind: 'expansion', label: 'Camera connector', specs: [['Type', 'CSI-2, 22-pin mini FFC']] },
    { ...gpio40(), label: '40-pin GPIO footprint', specs: [['Pins', '40 (2.54 mm), unpopulated'], ['Logic', '3.3 V']] },
    sdSlot(),
  ],
};

const ORANGE_PI_5: HardwareProfile = {
  id: 'orange-pi-5',
  name: 'Orange Pi 5',
  vendor: 'Xunlong',
  series: 'rockchip-sbc',
  archetype: 'sbc',
  assembly: 'board',
  layout: OPI5_LAYOUT,
  parts: [
    { id: 'soc', kind: 'cpu', label: 'Rockchip RK3588S', specs: [['CPU', '4× Cortex-A76 2.4 GHz + 4× Cortex-A55 1.8 GHz'], ['GPU', 'Mali-G610 MP4'], ['NPU', '6 TOPS']] },
    { id: 'ram', kind: 'ram', label: 'LPDDR4 / LPDDR4X', count: 2, specs: [['Options', '4, 8, 16 or 32 GB']] },
    { id: 'eth', kind: 'nic', label: 'Gigabit Ethernet', specs: [['Speed', '1 Gbit/s']] },
    { id: 'usb3', kind: 'expansion', label: 'USB 3.0 port', specs: [['Ports', '1']] },
    { id: 'usb2', kind: 'expansion', label: 'USB 2.0 ports', count: 2, specs: [['Ports', '2']] },
    { id: 'usbc', kind: 'expansion', label: 'USB-C 3.1', specs: [['Modes', 'Data and DisplayPort alt mode']] },
    { id: 'hdmi', kind: 'expansion', label: 'HDMI 2.1', specs: [['Output', 'up to 8K60']] },
    { id: 'power', kind: 'power', label: 'USB-C power', specs: [['Input', '5 V, 4 A']] },
    { id: 'gpio', kind: 'expansion', label: '26-pin header', specs: [['Pins', '26 (2.54 mm)'], ['Logic', '3.3 V']] },
    { id: 'nvme', kind: 'storage', label: 'M.2 M-key slot', specs: [['Interface', 'PCIe 2.0 ×1, NVMe'], ['Size', '2230 / 2242, underside']] },
    sdSlot(),
  ],
};

const ROCK_5B: HardwareProfile = {
  id: 'radxa-rock-5b',
  name: 'Radxa ROCK 5B',
  vendor: 'Radxa',
  series: 'rockchip-sbc',
  archetype: 'sbc',
  assembly: 'board',
  layout: ROCK5B_LAYOUT,
  parts: [
    { id: 'soc', kind: 'cpu', label: 'Rockchip RK3588', specs: [['CPU', '4× Cortex-A76 2.4 GHz + 4× Cortex-A55 1.8 GHz'], ['GPU', 'Mali-G610 MC4'], ['NPU', '6 TOPS']] },
    { id: 'ram', kind: 'ram', label: 'LPDDR4X', count: 2, specs: [['Options', '4 to 32 GB']] },
    { id: 'eth', kind: 'nic', label: '2.5 Gigabit Ethernet', specs: [['Controller', 'Realtek RTL8125B'], ['PoE', 'With a PoE HAT']] },
    { id: 'usb3', kind: 'expansion', label: 'USB 3.0 ports', count: 2, specs: [['Ports', '2']] },
    { id: 'usb2', kind: 'expansion', label: 'USB 2.0 ports', count: 2, specs: [['Ports', '2']] },
    { id: 'hdmi', kind: 'expansion', label: 'HDMI outputs', count: 2, specs: [['Output', '8K60 and 4K60']] },
    { id: 'hdmiin', kind: 'expansion', label: 'HDMI input', specs: [['Input', 'up to 4K60']] },
    { id: 'power', kind: 'power', label: 'USB-C PD power', specs: [['Input', '9–20 V, USB PD']] },
    { id: 'fan', kind: 'cooling', label: 'Fan header', specs: [['Connector', '2-pin, 5 V PWM']] },
    gpio40(),
    { id: 'nvme', kind: 'storage', label: 'M.2 M-key slot', specs: [['Interface', 'PCIe 3.0 ×4, NVMe'], ['Size', '2280, underside']] },
    sdSlot(),
  ],
};

const JETSON_ORIN_NANO: HardwareProfile = {
  id: 'nvidia-jetson-orin-nano',
  name: 'Jetson Orin Nano Developer Kit',
  vendor: 'NVIDIA',
  series: 'nvidia-jetson',
  archetype: 'sbc',
  assembly: 'board',
  layout: JETSON_LAYOUT,
  parts: [
    { id: 'soc', kind: 'cpu', label: 'Jetson Orin Nano module', specs: [['CPU', '6× Arm Cortex-A78AE'], ['GPU', '1024-core Ampere, 32 Tensor Cores'], ['Memory', '8 GB 128-bit LPDDR5, on the module'], ['AI', '40 TOPS (67 TOPS in Super mode)']] },
    { id: 'fan', kind: 'cooling', label: 'Heatsink fan', specs: [['Type', 'PWM fan on the module heatsink']] },
    { id: 'usb3', kind: 'expansion', label: 'USB 3.2 Gen 2 ports', count: 4, specs: [['Ports', '4 × type A, 10 Gbit/s']] },
    { id: 'usbc', kind: 'expansion', label: 'USB-C', specs: [['Role', 'Device mode and recovery']] },
    { id: 'eth', kind: 'nic', label: 'Gigabit Ethernet', specs: [['Speed', '1 Gbit/s']] },
    { id: 'dp', kind: 'expansion', label: 'DisplayPort 1.2', specs: [['Output', 'DisplayPort with MST']] },
    { id: 'power', kind: 'power', label: 'DC barrel jack', specs: [['Input', '19 V']] },
    gpio40(),
    { id: 'nvme', kind: 'storage', label: 'M.2 M-key slots', count: 2, specs: [['Slots', 'PCIe 3.0 ×4 (2280) and ×2 (2230), underside']] },
    { ...sdSlot('Boot, on the module'), label: 'microSD slot' },
  ],
};

const ODROID_N2PLUS: HardwareProfile = {
  id: 'hardkernel-odroid-n2-plus',
  name: 'ODROID-N2+',
  vendor: 'Hardkernel',
  series: 'odroid',
  archetype: 'sbc',
  assembly: 'board',
  layout: ODROID_LAYOUT,
  parts: [
    { id: 'soc', kind: 'cpu', label: 'Amlogic S922X', specs: [['CPU', '4× Cortex-A73 2.4 GHz + 2× Cortex-A53 2.0 GHz'], ['GPU', 'Mali-G52'], ['Cooling', 'Large passive heatsink']] },
    { id: 'ram', kind: 'ram', label: 'DDR4', count: 2, specs: [['Options', '2 or 4 GB']] },
    { id: 'eth', kind: 'nic', label: 'Gigabit Ethernet', specs: [['PHY', 'Realtek RTL8211F']] },
    { id: 'usb3', kind: 'expansion', label: 'USB 3.0 ports', count: 4, specs: [['Ports', '4 (shared hub)']] },
    { id: 'hdmi', kind: 'expansion', label: 'HDMI 2.0', specs: [['Output', 'up to 4K60']] },
    { id: 'power', kind: 'power', label: 'DC barrel jack', specs: [['Input', '7.5–18 V (12 V, 2 A adapter)']] },
    { id: 'gpio', kind: 'expansion', label: '40-pin expansion header', specs: [['Pins', '40 (2.54 mm)'], ['Logic', '3.3 V']] },
    sdSlot(),
  ],
};

// ---------- series ----------

export const RPI_SERIES: HardwareProfile = { ...RPI4, id: 'raspberry-pi', name: 'Raspberry Pi', assembly: 'board', parts: RPI4.parts.map((p) => ({ ...p, specs: p.specs.filter(([k]) => k !== 'CPU' && k !== 'Type') })) };
const ROCKCHIP_SERIES: HardwareProfile = {
  ...ORANGE_PI_5,
  id: 'rockchip-sbc',
  name: 'Rockchip single-board computer',
  vendor: '',
  parts: ORANGE_PI_5.parts.map((p) => (p.id === 'soc' ? { ...p, label: 'Rockchip SoC', specs: [['Family', 'RK35xx / RK33xx']] } : { ...p, specs: p.specs.filter(([k]) => k !== 'Options') })),
};
const JETSON_SERIES: HardwareProfile = { ...JETSON_ORIN_NANO, id: 'nvidia-jetson', name: 'NVIDIA Jetson', parts: JETSON_ORIN_NANO.parts.map((p) => (p.id === 'soc' ? { ...p, label: 'Jetson module', specs: [['Family', 'Jetson Nano, Xavier or Orin']] } : p)) };
const ODROID_SERIES: HardwareProfile = { ...ODROID_N2PLUS, id: 'odroid', name: 'ODROID', parts: ODROID_N2PLUS.parts.map((p) => (p.id === 'soc' ? { ...p, label: 'SoC', specs: [['Family', 'Amlogic or Samsung Exynos']] } : p)) };

export const SBC_GENERIC: HardwareProfile = {
  id: 'sbc-generic',
  name: 'Single-board computer',
  vendor: '',
  series: null,
  archetype: 'sbc',
  assembly: 'board',
  parts: [
    { id: 'soc', kind: 'cpu', label: 'SoC', specs: [['Type', 'Arm system-on-chip']] },
    { id: 'ram', kind: 'ram', label: 'Memory', specs: [] },
    { id: 'eth', kind: 'nic', label: 'Ethernet', specs: [] },
    { id: 'usb2', kind: 'expansion', label: 'USB ports', count: 2, specs: [] },
    { id: 'gpio', kind: 'expansion', label: 'GPIO header', specs: [] },
    { id: 'sd', kind: 'storage', label: 'Storage slot', specs: [['Type', 'microSD or eMMC']] },
  ],
};

export const SBC_PROFILES = [RPI5, RPI4, RPI3BPLUS, RPI_ZERO2W, ORANGE_PI_5, ROCK_5B, JETSON_ORIN_NANO, ODROID_N2PLUS, RPI_SERIES, ROCKCHIP_SERIES, JETSON_SERIES, ODROID_SERIES];

export const SBC_EXACT = [
  { test: /raspberry pi 5\b/i, profile: RPI5 },
  { test: /raspberry pi 4\b/i, profile: RPI4 },
  { test: /raspberry pi 3 model b (plus|\+)/i, profile: RPI3BPLUS },
  { test: /raspberry pi zero 2\s*w\b/i, profile: RPI_ZERO2W },
  { test: /orange ?pi 5(?![\s-]*(plus|\+|pro|max|ultra|b\b))/i, profile: ORANGE_PI_5 },
  { test: /rock[\s-]*5[\s-]*(b|model b)\b/i, profile: ROCK_5B },
  { test: /jetson orin nano/i, profile: JETSON_ORIN_NANO },
  { test: /odroid[\s-]*n2(\+|\s*plus|plus)/i, profile: ODROID_N2PLUS },
];

export const SBC_SERIES = [
  { test: /raspberry pi/i, profile: RPI_SERIES },
  { test: /orange ?pi|radxa|\brock ?(pi|\d)|rockchip|rk3[35]\d{2}/i, profile: ROCKCHIP_SERIES },
  { test: /jetson/i, profile: JETSON_SERIES },
  { test: /odroid|hardkernel/i, profile: ODROID_SERIES },
];
