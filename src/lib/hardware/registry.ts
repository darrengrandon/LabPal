import type { Archetype } from '../types';

/**
 * Hardware profiles for the 3D Inspector. A host's DMI / device-tree model string (or demo
 * metadata) resolves to the most specific profile: exact model → series → device class, so every
 * device has an inspectable model. Pure; the procedural 3D assembly is picked by `assembly`.
 *
 * Specs are published, model-level facts. Anything per-unit (installed RAM, drives, live load,
 * temperatures) comes from telemetry at render time, not from here.
 */

export type PartKind = 'cpu' | 'ram' | 'storage' | 'nic' | 'power' | 'cooling' | 'expansion' | 'gpu' | 'management' | 'mechanical';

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

/** Raspberry Pi 40-pin header, pin 1 first (Broadcom numbering, primary function). */
export const PI_PINOUT = [
  '3V3', '5V', 'GPIO2 SDA', '5V', 'GPIO3 SCL', 'GND', 'GPIO4', 'GPIO14 TXD', 'GND', 'GPIO15 RXD',
  'GPIO17', 'GPIO18 PCM_CLK', 'GPIO27', 'GND', 'GPIO22', 'GPIO23', '3V3', 'GPIO24', 'GPIO10 MOSI', 'GND',
  'GPIO9 MISO', 'GPIO25', 'GPIO11 SCLK', 'GPIO8 CE0', 'GND', 'GPIO7 CE1', 'GPIO0 ID_SD', 'GPIO1 ID_SC', 'GPIO5', 'GND',
  'GPIO6', 'GPIO12 PWM0', 'GPIO13 PWM1', 'GND', 'GPIO19 PCM_FS', 'GPIO16', 'GPIO26', 'GPIO20 PCM_DIN', 'GND', 'GPIO21 PCM_DOUT',
] as const;

export type Assembly = 'rpi5' | 'rpi4' | 'board' | 'server' | 'switch' | 'minipc' | 'nas' | 'tower';

export type HardwareProfile = {
  id: string;
  name: string;
  vendor: string;
  /** Series id for the fallback chain, e.g. "raspberry-pi"; null for class profiles. */
  series: string | null;
  archetype: Archetype;
  assembly: Assembly;
  parts: PartDef[];
};

export type MatchLevel = 'exact' | 'series' | 'class';
export type ResolvedProfile = { profile: HardwareProfile; level: MatchLevel };

// ---------- shared part templates ----------
const fan = (count: number, note: string): PartDef => ({ id: 'fans', kind: 'cooling', label: count === 1 ? 'Fan' : 'Fans', count, specs: [['Count', String(count)], ['Type', note]] });
const psu = (count: number, rating: string): PartDef => ({ id: 'psu', kind: 'power', label: count > 1 ? 'Power supplies' : 'Power supply', count, specs: [['Count', String(count)], ['Rating', rating]] });

// ---------- exact models ----------
const RPI5: HardwareProfile = {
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

const RPI4: HardwareProfile = {
  ...RPI5,
  id: 'raspberry-pi-4',
  name: 'Raspberry Pi 4 Model B',
  assembly: 'rpi4',
  parts: [
    { id: 'soc', kind: 'cpu', label: 'BCM2711 SoC', specs: [['CPU', '4× Arm Cortex-A72, 1.5–1.8 GHz'], ['GPU', 'VideoCore VI']] },
    { id: 'ram', kind: 'ram', label: 'LPDDR4 SDRAM', specs: [['Type', 'LPDDR4-3200'], ['Options', '1, 2, 4 or 8 GB']] },
    { id: 'eth', kind: 'nic', label: 'Gigabit Ethernet', specs: [['Speed', '1 Gbit/s']] },
    { id: 'usb3', kind: 'expansion', label: 'USB 3.0 ports', count: 2, specs: [['Ports', '2']] },
    { id: 'usb2', kind: 'expansion', label: 'USB 2.0 ports', count: 2, specs: [['Ports', '2']] },
    { id: 'hdmi', kind: 'expansion', label: 'Micro-HDMI', count: 2, specs: [['Ports', '2'], ['Output', 'up to 4Kp60']] },
    { id: 'gpio', kind: 'expansion', label: '40-pin GPIO header', pinout: PI_PINOUT, specs: [['Pins', '40 (2.54 mm)'], ['Logic', '3.3 V']] },
    { id: 'power', kind: 'power', label: 'USB-C power', specs: [['Input', '5 V, 3 A']] },
    { id: 'sd', kind: 'storage', label: 'microSD slot', specs: [['Use', 'Boot and storage']] },
  ],
};

const SERVER_PARTS = (opts: { cpus: string; dimms: number; bays: string; fans: number; psu: string; nic: string }): PartDef[] => [
  { id: 'cpu', kind: 'cpu', label: 'Processors', count: 2, specs: [['Sockets', '2'], ['Family', opts.cpus]] },
  { id: 'ram', kind: 'ram', label: 'Memory (DIMMs)', count: opts.dimms, specs: [['Slots', String(opts.dimms)], ['Type', 'DDR4 RDIMM / LRDIMM']] },
  { id: 'bays', kind: 'storage', label: 'Drive bays', specs: [['Front bays', opts.bays]] },
  { id: 'nic', kind: 'nic', label: 'Network daughter card', specs: [['Ports', opts.nic]] },
  fan(opts.fans, 'Hot-swap'),
  psu(2, opts.psu),
  { id: 'idrac', kind: 'management', label: 'iDRAC 9', specs: [['Role', 'Out-of-band management']] },
  { id: 'pcie', kind: 'expansion', label: 'PCIe risers', specs: [['Slots', 'Riser dependent']] },
];

const R740: HardwareProfile = {
  id: 'dell-poweredge-r740',
  name: 'Dell PowerEdge R740',
  vendor: 'Dell',
  series: 'dell-poweredge',
  archetype: 'rack2u',
  assembly: 'server',
  parts: SERVER_PARTS({ cpus: '1st / 2nd gen Intel Xeon Scalable', dimms: 24, bays: 'Up to 16 × 2.5″ or 8 × 3.5″', fans: 6, psu: 'Hot-plug, redundant', nic: '4 × 1 GbE or 10 GbE / SFP+' }),
};

const R640: HardwareProfile = {
  ...R740,
  id: 'dell-poweredge-r640',
  name: 'Dell PowerEdge R640',
  archetype: 'rack1u',
  parts: SERVER_PARTS({ cpus: '1st / 2nd gen Intel Xeon Scalable', dimms: 24, bays: 'Up to 10 × 2.5″', fans: 8, psu: 'Hot-plug, redundant', nic: '4 × 1 GbE or 10 GbE / SFP+' }),
};

const USW24POE: HardwareProfile = {
  id: 'unifi-usw-24-poe',
  name: 'UniFi Switch 24 PoE',
  vendor: 'Ubiquiti',
  series: 'unifi-switch',
  archetype: 'switch',
  assembly: 'switch',
  parts: [
    { id: 'ports', kind: 'nic', label: 'RJ45 ports', count: 24, specs: [['Ports', '24 × 1 GbE'], ['PoE', '16 × PoE+ (802.3at)']] },
    { id: 'sfp', kind: 'nic', label: 'SFP uplinks', count: 2, specs: [['Ports', '2 × 1G SFP']] },
    { id: 'poe', kind: 'power', label: 'PoE budget', specs: [['Total', '95 W']] },
    { id: 'mgmt', kind: 'management', label: 'Management', specs: [['Managed by', 'UniFi Network']] },
  ],
};

const DS923: HardwareProfile = {
  id: 'synology-ds923plus',
  name: 'Synology DS923+',
  vendor: 'Synology',
  series: 'synology-nas',
  archetype: 'nas',
  assembly: 'nas',
  parts: [
    { id: 'cpu', kind: 'cpu', label: 'AMD Ryzen R1600', specs: [['Cores', '2 cores, 4 threads']] },
    { id: 'ram', kind: 'ram', label: 'Memory', specs: [['Type', 'DDR4 ECC SO-DIMM'], ['Slots', '2']] },
    { id: 'bays', kind: 'storage', label: 'Drive bays', count: 4, specs: [['Bays', '4 × 3.5″ / 2.5″ SATA'], ['M.2', '2 × NVMe 2280 (cache or pool)']] },
    { id: 'nic', kind: 'nic', label: 'Ethernet', count: 2, specs: [['Ports', '2 × 1 GbE'], ['Upgrade', '10 GbE via PCIe slot']] },
    fan(2, '92 mm, rear'),
    { id: 'pcie', kind: 'expansion', label: 'PCIe slot', specs: [['Slot', '1 × Gen3 ×2']] },
  ],
};

const OPTIPLEX_MICRO: HardwareProfile = {
  id: 'dell-optiplex-micro',
  name: 'Dell OptiPlex Micro',
  vendor: 'Dell',
  series: 'business-mini-pc',
  archetype: 'minipc',
  assembly: 'minipc',
  parts: [
    { id: 'cpu', kind: 'cpu', label: 'Processor', specs: [['Family', 'Intel Core (T-series, 35 W)']] },
    { id: 'ram', kind: 'ram', label: 'Memory', count: 2, specs: [['Slots', '2 × DDR4 SO-DIMM']] },
    { id: 'nvme', kind: 'storage', label: 'M.2 SSD', specs: [['Slot', 'M.2 2280 NVMe']] },
    { id: 'nic', kind: 'nic', label: 'Ethernet', specs: [['Speed', '1 GbE (Intel)']] },
    fan(1, 'Blower'),
    { id: 'power', kind: 'power', label: 'External adapter', specs: [['Input', '19.5 V barrel or USB-C (model dependent)']] },
  ],
};

// ---------- series ----------
const RPI_SERIES: HardwareProfile = { ...RPI4, id: 'raspberry-pi', name: 'Raspberry Pi', assembly: 'board', parts: RPI4.parts.map((p) => ({ ...p, specs: p.specs.filter(([k]) => k !== 'CPU' && k !== 'Type') })) };
const POWEREDGE_SERIES = (archetype: Archetype): HardwareProfile => ({
  ...R740,
  id: `dell-poweredge-${archetype}`,
  name: 'Dell PowerEdge',
  archetype,
  parts: SERVER_PARTS({ cpus: 'Intel Xeon or AMD EPYC', dimms: archetype === 'rack1u' ? 16 : 24, bays: 'Model dependent', fans: archetype === 'rack1u' ? 8 : 6, psu: 'Hot-plug, redundant', nic: 'Model dependent' }),
});
const SWITCH_PARTS = (mgmt: string): PartDef[] => [
  { id: 'ports', kind: 'nic', label: 'RJ45 ports', count: 24, specs: [['Ports', 'Model dependent']] },
  { id: 'sfp', kind: 'nic', label: 'SFP uplinks', count: 2, specs: [['Ports', 'Model dependent']] },
  { id: 'power', kind: 'power', label: 'Power', specs: [['Input', 'Internal PSU']] },
  { id: 'mgmt', kind: 'management', label: 'Management', specs: [['Managed by', mgmt]] },
];
const UNIFI_SERIES: HardwareProfile = { ...USW24POE, id: 'unifi-switch', name: 'UniFi switch', parts: SWITCH_PARTS('UniFi Network') };
const SYNOLOGY_SERIES: HardwareProfile = {
  ...DS923,
  id: 'synology-nas',
  name: 'Synology NAS',
  parts: DS923.parts.filter((p) => p.id !== 'pcie').map((p) => (p.id === 'bays' ? { ...p, specs: [['Bays', 'Model dependent']] } : p.id === 'cpu' ? { ...p, label: 'Processor', specs: [['Family', 'Model dependent']] } : p)),
};
const MINIPC_SERIES: HardwareProfile = { ...OPTIPLEX_MICRO, id: 'business-mini-pc', name: 'Business mini PC', vendor: '' };

// ---------- classes (always available) ----------
const CLASS: Record<Archetype, HardwareProfile> = {
  sbc: { id: 'sbc-generic', name: 'Single-board computer', vendor: '', series: null, archetype: 'sbc', assembly: 'board', parts: [
    { id: 'soc', kind: 'cpu', label: 'SoC', specs: [['Type', 'Arm system-on-chip']] },
    { id: 'ram', kind: 'ram', label: 'Memory', specs: [] },
    { id: 'eth', kind: 'nic', label: 'Ethernet', specs: [] },
    { id: 'usb2', kind: 'expansion', label: 'USB ports', count: 2, specs: [] },
    { id: 'gpio', kind: 'expansion', label: 'GPIO header', specs: [] },
    { id: 'sd', kind: 'storage', label: 'Storage slot', specs: [['Type', 'microSD or eMMC']] },
  ] },
  minipc: { ...MINIPC_SERIES, id: 'mini-pc-generic', name: 'Mini PC', series: null, parts: MINIPC_SERIES.parts.map((p) => ({ ...p, specs: p.id === 'cpu' ? [['Family', 'x86-64 or Arm']] : p.specs.filter(([k]) => k !== 'Input') })) },
  nas: { ...SYNOLOGY_SERIES, id: 'nas-generic', name: 'NAS', vendor: '', series: null },
  tower: { id: 'tower-generic', name: 'Tower server', vendor: '', series: null, archetype: 'tower', assembly: 'tower', parts: [
    { id: 'cpu', kind: 'cpu', label: 'Processor', specs: [] },
    { id: 'ram', kind: 'ram', label: 'Memory', count: 4, specs: [['Slots', 'Usually 4 × DIMM']] },
    { id: 'gpu', kind: 'gpu', label: 'Graphics card', specs: [['Slot', 'PCIe ×16']] },
    { id: 'bays', kind: 'storage', label: 'Drives', count: 2, specs: [['Bays', '3.5″ / 2.5″ SATA, M.2']] },
    { id: 'nic', kind: 'nic', label: 'Ethernet', specs: [] },
    psu(1, 'ATX'),
    fan(2, 'Case fans'),
  ] },
  rack1u: { ...POWEREDGE_SERIES('rack1u'), id: 'rack-1u-generic', name: '1U server', vendor: '', series: null, parts: SERVER_PARTS({ cpus: 'x86-64', dimms: 16, bays: 'Model dependent', fans: 8, psu: 'Redundant', nic: 'Model dependent' }).filter((p) => p.id !== 'idrac') },
  rack2u: { ...POWEREDGE_SERIES('rack2u'), id: 'rack-2u-generic', name: '2U server', vendor: '', series: null, parts: SERVER_PARTS({ cpus: 'x86-64', dimms: 24, bays: 'Model dependent', fans: 6, psu: 'Redundant', nic: 'Model dependent' }).filter((p) => p.id !== 'idrac') },
  rack4u: { ...POWEREDGE_SERIES('rack4u'), id: 'rack-4u-generic', name: '4U server', vendor: '', series: null, parts: SERVER_PARTS({ cpus: 'x86-64', dimms: 24, bays: 'Model dependent', fans: 6, psu: 'Redundant', nic: 'Model dependent' }).filter((p) => p.id !== 'idrac') },
  switch: { ...UNIFI_SERIES, id: 'switch-generic', name: 'Network switch', vendor: '', series: null, parts: SWITCH_PARTS('Web UI or CLI') },
};

/** Extra component profiles used inside assemblies when telemetry reports them. */
export const COMPONENTS = {
  gpu: { id: 'gpu-generic', kind: 'gpu', label: 'Graphics card', specs: [['Slot', 'PCIe ×16']] },
  psu: psu(1, 'ATX'),
} satisfies Record<string, PartDef>;

type Rule = { test: RegExp; profile: HardwareProfile | ((a: Archetype) => HardwareProfile) };

const EXACT: Rule[] = [
  { test: /raspberry pi 5\b/i, profile: RPI5 },
  { test: /raspberry pi 4\b/i, profile: RPI4 },
  { test: /poweredge r740(xd)?\b/i, profile: R740 },
  { test: /poweredge r640\b/i, profile: R640 },
  { test: /usw[- ]?24[- ]?poe|switch 24 poe/i, profile: USW24POE },
  { test: /ds923\+/i, profile: DS923 },
  { test: /optiplex\s+\d{4}\s+(micro|mff)/i, profile: OPTIPLEX_MICRO },
];

const SERIES: Rule[] = [
  { test: /raspberry pi/i, profile: RPI_SERIES },
  { test: /poweredge/i, profile: (a) => POWEREDGE_SERIES(a === 'rack1u' || a === 'rack4u' ? a : 'rack2u') },
  { test: /unifi|\busw[- ]/i, profile: UNIFI_SERIES },
  { test: /synology|\bds\d{3,4}\+?/i, profile: SYNOLOGY_SERIES },
  { test: /optiplex|thinkcentre|elitedesk|prodesk|\bnuc\b/i, profile: MINIPC_SERIES },
];

/**
 * Most specific profile for a host. A match is only used when it agrees with the host's class
 * (archetype): someone who set "tower" for a Pi in a case gets the tower model, not a bare board.
 */
export function resolveProfile(host: { model: string; archetype: Archetype }): ResolvedProfile {
  const model = host.model ?? '';
  const pick = (rules: Rule[]) => {
    for (const r of rules) {
      if (!r.test.test(model)) continue;
      const p = typeof r.profile === 'function' ? r.profile(host.archetype) : r.profile;
      if (p.archetype === host.archetype) return p;
    }
    return null;
  };
  const exact = pick(EXACT);
  if (exact) return { profile: exact, level: 'exact' };
  const series = pick(SERIES);
  if (series) return { profile: series, level: 'series' };
  return { profile: CLASS[host.archetype] ?? CLASS.minipc, level: 'class' };
}

export const ALL_PROFILES: HardwareProfile[] = [RPI5, RPI4, R740, R640, USW24POE, DS923, OPTIPLEX_MICRO, RPI_SERIES, UNIFI_SERIES, SYNOLOGY_SERIES, MINIPC_SERIES, ...Object.values(CLASS)];
