import type { Archetype } from '../types';
import type { Mat } from './shapes';

/**
 * Profile types for the hardware registry (`registry.ts`) and its catalog (`catalog/`). Pure data:
 * a profile names a model, lists its parts with published specs, and, where the model has its own
 * geometry, carries a layout the procedural assembly for its class reads.
 */

export type PartKind = 'cpu' | 'ram' | 'storage' | 'nic' | 'power' | 'cooling' | 'expansion' | 'gpu' | 'management' | 'mechanical' | 'external';

export type PartDef = {
  /** Stable id used for picking, the parts list and deep links, e.g. "soc". */
  id: string;
  kind: PartKind;
  /** Tells otherwise identical parts apart in lists, e.g. a drive's device name. */
  sub?: string;
  label: string;
  /** Published specs: [label, value]. */
  specs: [string, string][];
  /** How many identical parts the assembly draws (fans, DIMMs, bays…). */
  count?: number;
  /** Header pin functions, pin 1 first (odd pins on one row, even on the other). */
  pinout?: readonly string[];
};

export type Assembly = 'rpi5' | 'rpi4' | 'board' | 'server' | 'switch' | 'minipc' | 'nas' | 'tower';

// ---------- layouts ----------

/**
 * A component on a single-board computer: centre (x, y) in board millimetres from the corner by
 * the first mounting hole (x along the long side, y towards the header edge), size w × d, height
 * h above the top face. `under` puts it on the underside instead.
 */
export type Comp = { x: number; y: number; w: number; d: number; h: number; m: Mat; lift?: number; under?: boolean };

export type BoardLayout = {
  kind: 'board';
  /** Board length (x) and width (y), mm. */
  L: number;
  W: number;
  holes: [number, number][];
  /** Boxes per part id. */
  comps: Record<string, Comp[]>;
  /** Pin header: centre, pins per row, rows, unpopulated (pads only, as on a Zero). */
  header?: { part: string; x: number; y: number; perRow: number; rows: 1 | 2; pads?: boolean };
  /** M.2 sockets: centre of the stick, direction of its length, top or underside. */
  m2?: { part: string; x: number; y: number; along: 'x' | 'y'; under?: boolean; len?: 30 | 42 | 80 }[];
  /** Card slot on the underside at the board's left edge (x = 0) or bottom edge (y = 0). */
  sd?: { part: string; x: number; y: number; edge: 'left' | 'bottom' };
  /** Model name in silkscreen. */
  label?: { x: number; y: number; w: number };
  leds?: { part: string; x: number; y: number; role: 'power' | 'activity' | 'link' | 'status' }[];
};

export type MiniPcLayout = {
  kind: 'minipc';
  /** Chassis width (x), height (y), depth (z), mm. */
  W: number;
  H: number;
  D: number;
  /**
   * blower: a side blower and a heat pipe to a rear fin stack (business tiny PCs);
   * fan: a top-down fan over a heatsink on the CPU (NUC-style); soc: a large centrifugal fan over
   * an Apple system on a chip.
   */
  cooler: 'blower' | 'fan' | 'soc';
  /** CPU package centre (x, z). */
  cpu: [number, number];
  /** Fan centre (x, z) and radius. */
  fan: [number, number, number];
  /** SO-DIMM stack centre (x, z); null: memory on the package or soldered. */
  ram: [number, number] | null;
  /** M.2 sockets: stick centre (x, z) and direction. */
  m2: [number, number, 'x' | 'z'][];
  /** Rear RJ45 centres along x; SFP+ cages along x (MS-01). */
  rj45: number[];
  sfp?: number[];
  /** Low-profile PCIe slot (bracket centre x) on a riser, as on the M720q / MS-01. */
  pcie?: number;
  power: 'barrel' | 'usbc' | 'internal';
  /** Rear power inlet centre x (default near the right edge). */
  powerX?: number;
  /** Internal power supply block: centre (x, z), width, depth. */
  psu?: [number, number, number, number];
  /** Front USB-A openings. */
  frontUsb: number;
  /** Memory and M.2 on the underside of a raised board (NUC-style). */
  under?: boolean;
  /** Draw the Ethernet controller chip behind the jacks (default true). */
  nicChip?: boolean;
  /** Soldered SSD packages (x, z), drawn as part `ssd`. */
  ssd?: [number, number][];
  /** Other openings: part id, centre x, size, front or rear face, height of the centre. */
  io?: { part: string; x: number; w: number; h: number; face: 'front' | 'rear'; y?: number }[];
};

export type NasLayout = {
  kind: 'nas';
  W: number;
  H: number;
  D: number;
  /** vertical: hot-swap trays side by side (Synology, QNAP); horizontal: drives stacked flat (towers). */
  orientation: 'vertical' | 'horizontal';
  /** Horizontal only: columns of stacked drives. */
  columns?: number;
  /** Optional override for drive bay form factor (3.5″ vs 2.5″). */
  bayForm?: '35' | '25';
  fanMm: 80 | 92 | 120 | 140;
  /** M.2 sockets on the board (cache / pool). */
  m2: number;
};

export type TowerLayout = {
  kind: 'tower';
  bayForm: '35' | '25';
};

export type ServerLayout = {
  kind: 'server';
  /** Front bays: count and form; 2.5″ bays stand on edge in 2U and taller. */
  bays: number;
  bayForm: '25' | '35';
  sockets: 1 | 2;
  /** Front status LCD on the left ear (Dell 12G / 13G). */
  lcd?: boolean;
};

export type SwitchLayout = {
  kind: 'switch';
  W: number;
  H: number;
  D: number;
  /** Front touch screen or status display (UniFi). */
  lcd?: boolean;
  /** Internal PSU and fan (false: external adapter, fanless). */
  psu: boolean;
  fan: boolean;
  /** Front 3.5″ bay (UniFi Dream Machine Pro / SE). */
  bay?: boolean;
};

export type Layout = BoardLayout | MiniPcLayout | NasLayout | ServerLayout | SwitchLayout | TowerLayout;

export type HardwareProfile = {
  id: string;
  name: string;
  vendor: string;
  /** Series id for the fallback chain, e.g. "raspberry-pi"; null for class profiles. */
  series: string | null;
  archetype: Archetype;
  assembly: Assembly;
  parts: PartDef[];
  layout?: Layout;
};

/** The layout of a profile if it is of the given kind. */
export function layoutOf<K extends Layout['kind']>(p: HardwareProfile, kind: K): Extract<Layout, { kind: K }> | undefined {
  return p.layout?.kind === kind ? (p.layout as Extract<Layout, { kind: K }>) : undefined;
}

export type MatchLevel = 'exact' | 'series' | 'class';
export type ResolvedProfile = { profile: HardwareProfile; level: MatchLevel };

// ---------- shared part templates ----------

export const fanPart = (count: number, note: string): PartDef => ({ id: 'fans', kind: 'cooling', label: count === 1 ? 'Fan' : 'Fans', count, specs: [['Count', String(count)], ['Type', note]] });
export const psuPart = (count: number, rating: string): PartDef => ({ id: 'psu', kind: 'power', label: count > 1 ? 'Power supplies' : 'Power supply', count, specs: [['Count', String(count)], ['Rating', rating]] });

/** Raspberry Pi 40-pin header, pin 1 first (Broadcom numbering, primary function). */
export const PI_PINOUT = [
  '3V3', '5V', 'GPIO2 SDA', '5V', 'GPIO3 SCL', 'GND', 'GPIO4', 'GPIO14 TXD', 'GND', 'GPIO15 RXD',
  'GPIO17', 'GPIO18 PCM_CLK', 'GPIO27', 'GND', 'GPIO22', 'GPIO23', '3V3', 'GPIO24', 'GPIO10 MOSI', 'GND',
  'GPIO9 MISO', 'GPIO25', 'GPIO11 SCLK', 'GPIO8 CE0', 'GND', 'GPIO7 CE1', 'GPIO0 ID_SD', 'GPIO1 ID_SC', 'GPIO5', 'GND',
  'GPIO6', 'GPIO12 PWM0', 'GPIO13 PWM1', 'GND', 'GPIO19 PCM_FS', 'GPIO16', 'GPIO26', 'GPIO20 PCM_DIN', 'GND', 'GPIO21 PCM_DOUT',
] as const;
