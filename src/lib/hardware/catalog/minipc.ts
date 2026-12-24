import { fanPart, type HardwareProfile, type MiniPcLayout, type PartDef } from '../profile';

/**
 * Mini PCs, SFF and tiny desktops. Chassis sizes are the published width × height × depth;
 * boards are seen with the lid off. Business tiny PCs (ThinkCentre, OptiPlex, EliteDesk) have the
 * memory and SSD on top under a side blower; NUC-class boxes keep them on the underside, below
 * a top-down fan.
 */

type Io = NonNullable<MiniPcLayout['io']>[number];

// Business tiny chassis share one board arrangement: blower left, CPU centre, SO-DIMMs right.
const tiny = (W: number, H: number, D: number, more: Partial<MiniPcLayout> = {}): MiniPcLayout => ({
  kind: 'minipc',
  W,
  H,
  D,
  cooler: 'blower',
  cpu: [20, -5],
  fan: [-45, -20, 26],
  ram: [48, 46],
  m2: [[-35, 50, 'x']],
  rj45: [45],
  power: 'barrel',
  frontUsb: 2,
  ...more,
});

const cpuPart = (label: string, specs: [string, string][]): PartDef => ({ id: 'cpu', kind: 'cpu', label, specs });
const ramPart = (slots: number, type: string, max?: string): PartDef => ({ id: 'ram', kind: 'ram', label: 'Memory', count: slots, specs: [['Slots', `${slots} × ${type} SO-DIMM`], ...(max ? ([['Maximum', max]] as [string, string][]) : [])] });
const nvmePart = (slots: number, note: string): PartDef => ({ id: 'nvme', kind: 'storage', label: slots > 1 ? 'M.2 SSD slots' : 'M.2 SSD slot', count: slots, specs: [['Slots', note]] });
const nicPart = (ports: number, note: string): PartDef => ({ id: 'nic', kind: 'nic', label: 'Ethernet', count: ports, specs: [['Ports', note]] });
const powerPart = (note: string): PartDef => ({ id: 'power', kind: 'power', label: note.startsWith('Internal') ? 'Internal power supply' : 'External adapter', specs: [['Input', note]] });

// ---------- Lenovo ThinkCentre Tiny ----------

const TINY_LAYOUT = tiny(179, 34.5, 183, { pcie: -40 });
const thinkcentre = (id: string, model: string, cpu: [string, string][], nic: string, pcie: boolean): HardwareProfile => ({
  id,
  name: `Lenovo ThinkCentre ${model} Tiny`,
  vendor: 'Lenovo',
  series: 'lenovo-tiny',
  archetype: 'minipc',
  assembly: 'minipc',
  layout: pcie ? TINY_LAYOUT : { ...TINY_LAYOUT, pcie: undefined },
  parts: [
    cpuPart('Processor', cpu),
    ramPart(2, 'DDR4', '32 GB'),
    nvmePart(1, 'M.2 2280 NVMe'),
    nicPart(1, nic),
    fanPart(1, 'Blower'),
    ...(pcie ? [{ id: 'pcie', kind: 'expansion', label: 'PCIe riser slot', specs: [['Slot', 'PCIe ×8, low profile, with the optional riser']] } satisfies PartDef] : []),
    powerPart('Lenovo slim-tip adapter, 65 W or 90 W'),
  ],
});
const M720Q = thinkcentre('lenovo-m720q', 'M720q', [['Family', 'Intel Core 8th / 9th gen'], ['TDP', '35 W T-series (65 W option)']], '1 GbE (Intel I219-V)', true);
const M920Q = thinkcentre('lenovo-m920q', 'M920q', [['Family', 'Intel Core 8th / 9th gen, vPro'], ['TDP', '35 W T-series (65 W option)']], '1 GbE (Intel I219-LM)', true);
const M75Q = thinkcentre('lenovo-m75q', 'M75q', [['Family', 'AMD Ryzen PRO 3000 / 4000 / 5000 GE'], ['TDP', '35 W']], '1 GbE', false);
const LENOVO_TINY_SERIES: HardwareProfile = { ...M720Q, id: 'lenovo-tiny', name: 'Lenovo ThinkCentre Tiny', layout: { ...TINY_LAYOUT, pcie: undefined }, parts: M720Q.parts.filter((p) => p.id !== 'pcie').map((p) => (p.id === 'cpu' ? cpuPart('Processor', [['Family', 'Intel Core or AMD Ryzen (35 W)']]) : p)) };

// ---------- Dell OptiPlex Micro ----------

const OPTIPLEX_LAYOUT = tiny(182, 36, 178);
const optiplex = (id: string, model: string | null, cpu: string, ram: string, m2: number, nic: string): HardwareProfile => ({
  id,
  name: model ? `Dell OptiPlex ${model} Micro` : 'Dell OptiPlex Micro',
  vendor: 'Dell',
  series: 'business-mini-pc',
  archetype: 'minipc',
  assembly: 'minipc',
  layout: m2 > 1 ? { ...OPTIPLEX_LAYOUT, m2: [[-35, 50, 'x'], [-35, 74, 'x']] } : OPTIPLEX_LAYOUT,
  parts: [cpuPart('Processor', [['Family', cpu]]), ramPart(2, ram), nvmePart(m2, m2 > 1 ? 'M.2 2280 NVMe, second M.2 2230 / 2280' : 'M.2 2280 NVMe'), nicPart(1, nic), fanPart(1, 'Blower'), powerPart('19.5 V barrel or USB-C (model dependent)')],
});
const OPTIPLEX_MICRO = optiplex('dell-optiplex-micro', null, 'Intel Core (T-series, 35 W)', 'DDR4', 1, '1 GbE (Intel)');
const OPTIPLEX_3060 = optiplex('dell-optiplex-3060-micro', '3060', 'Intel Core 8th gen (35 W)', 'DDR4-2666', 1, '1 GbE');
const OPTIPLEX_3070 = optiplex('dell-optiplex-3070-micro', '3070', 'Intel Core 8th / 9th gen (35 W)', 'DDR4-2666', 1, '1 GbE');
const OPTIPLEX_5070 = optiplex('dell-optiplex-5070-micro', '5070', 'Intel Core 8th / 9th gen (35 W)', 'DDR4-2666', 1, '1 GbE (Intel I219-LM)');
const OPTIPLEX_7090 = optiplex('dell-optiplex-7090-micro', '7090', 'Intel Core 10th / 11th gen (35 W)', 'DDR4-3200', 2, '1 GbE (Intel I219-LM)');
const OPTIPLEX_7010 = optiplex('dell-optiplex-7010-micro', '7010', 'Intel Core 12th / 13th gen (35 W)', 'DDR4-3200', 2, '1 GbE (Intel I219-LM)');

// ---------- HP EliteDesk / ProDesk Mini ----------

const HP_LAYOUT = tiny(177, 34, 175, { m2: [[-35, 50, 'x'], [-35, 74, 'x']] });
const hpMini = (id: string, name: string, gen: string): HardwareProfile => ({
  id,
  name,
  vendor: 'HP',
  series: 'hp-mini',
  archetype: 'minipc',
  assembly: 'minipc',
  layout: HP_LAYOUT,
  parts: [cpuPart('Processor', [['Family', `Intel Core ${gen} gen (35 W or 65 W)`]]), ramPart(2, 'DDR4', '64 GB'), nvmePart(2, '2 × M.2 2280 NVMe'), nicPart(1, '1 GbE (Intel I219-LM)'), fanPart(1, 'Blower'), powerPart('HP 4.5 mm smart-pin adapter, 65 W or 90 W')],
});
const ELITEDESK_G4 = hpMini('hp-elitedesk-800-g4-mini', 'HP EliteDesk 800 G4 Mini', '8th');
const ELITEDESK_G5 = hpMini('hp-elitedesk-800-g5-mini', 'HP EliteDesk 800 G5 Mini', '8th / 9th');
const ELITEDESK_G6 = hpMini('hp-elitedesk-800-g6-mini', 'HP EliteDesk 800 G6 Mini', '10th');
const HP_MINI_SERIES: HardwareProfile = { ...ELITEDESK_G4, id: 'hp-mini', name: 'HP EliteDesk / ProDesk Mini', parts: ELITEDESK_G4.parts.map((p) => (p.id === 'cpu' ? cpuPart('Processor', [['Family', 'Intel Core (35 W or 65 W)']]) : p)) };

// ---------- NUC-class (memory and SSD on the underside) ----------

const nucLike = (W: number, H: number, D: number, more: Partial<MiniPcLayout>): MiniPcLayout => ({
  kind: 'minipc',
  W,
  H,
  D,
  cooler: 'fan',
  under: true,
  cpu: [22, -6],
  fan: [22, -6, 21],
  ram: [-18, 30],
  m2: [[-18, -25, 'x']],
  rj45: [-5],
  power: 'barrel',
  frontUsb: 2,
  ...more,
});

/** Intel / ASUS NUC by generation (NUC8 … NUC15): 2.5 GbE from the 11th gen, DDR5 from the 14th. */
export function nucProfile(gen: number, raw: string): HardwareProfile {
  const asus = gen >= 14;
  const lan = gen >= 11 ? '2.5 GbE (Intel i225 / i226)' : '1 GbE (Intel I219)';
  return {
    id: `intel-nuc-${gen}`,
    name: raw ? `${asus ? 'ASUS' : 'Intel'} NUC ${gen}` : 'Intel NUC',
    vendor: asus ? 'ASUS' : 'Intel',
    series: 'nuc',
    archetype: 'minipc',
    assembly: 'minipc',
    layout: nucLike(117, 37, 112, { m2: gen >= 11 ? [[-18, -25, 'x'], [-18, 2, 'x']] : [[-18, -25, 'x']] }),
    parts: [
      cpuPart('Processor', [['Family', gen >= 14 ? 'Intel Core Ultra' : `Intel Core ${gen}th gen (mobile)`]]),
      ramPart(2, gen >= 14 ? 'DDR5' : 'DDR4'),
      nvmePart(gen >= 11 ? 2 : 1, gen >= 11 ? 'M.2 2280 NVMe and M.2 2242' : 'M.2 2280 NVMe'),
      nicPart(1, lan),
      fanPart(1, 'Blower over the CPU heatsink'),
      powerPart('19 V barrel'),
    ],
  };
}
const NUC_SERIES: HardwareProfile = { ...nucProfile(11, ''), id: 'nuc', name: 'NUC-class mini PC', vendor: '' };

const SER_LAYOUT = nucLike(126, 42, 113, { cpu: [20, -8], fan: [20, -8, 22], ram: [-22, 30], m2: [[-20, -25, 'x']], rj45: [-20], power: 'barrel' });
const beelinkSer = (n: number): HardwareProfile => ({
  id: `beelink-ser${n}`,
  name: `Beelink SER${n}`,
  vendor: 'Beelink',
  series: 'beelink',
  archetype: 'minipc',
  assembly: 'minipc',
  layout: SER_LAYOUT,
  parts: [cpuPart('Processor', [['Family', n >= 7 ? 'AMD Ryzen 7000 HS' : n >= 6 ? 'AMD Ryzen 6000 / 7035 H' : 'AMD Ryzen 5000 U / H']]), ramPart(2, n >= 6 ? 'DDR5' : 'DDR4'), nvmePart(1, 'M.2 2280 NVMe, plus a 2.5″ SATA bay'), nicPart(1, n >= 7 ? '2.5 GbE' : '1 GbE'), fanPart(1, 'Top-down fan'), powerPart('19 V barrel')],
});
const SER5 = beelinkSer(5);
const SER6 = beelinkSer(6);
const SER7 = beelinkSer(7);
const EQ12: HardwareProfile = {
  id: 'beelink-eq12',
  name: 'Beelink EQ12',
  vendor: 'Beelink',
  series: 'beelink',
  archetype: 'minipc',
  assembly: 'minipc',
  layout: nucLike(120, 39, 120, { cpu: [-10, 10], fan: [-10, 10, 22], ram: [-20, 35], m2: [[-18, -20, 'x']], rj45: [-10, 8], power: 'internal', psu: [35, 10, 34, 50] }),
  parts: [cpuPart('Processor', [['Family', 'Intel N100 / N200 / N305'], ['TDP', '6–15 W']]), ramPart(1, 'DDR5-4800', '16 GB'), nvmePart(1, 'M.2 2280 NVMe'), nicPart(2, '2 × 2.5 GbE (Intel i226-V)'), fanPart(1, 'Top-down fan'), powerPart('Internal, AC inlet')],
};
const BEELINK_SERIES: HardwareProfile = { ...SER5, id: 'beelink', name: 'Beelink mini PC', parts: SER5.parts.map((p) => (p.id === 'cpu' ? cpuPart('Processor', [['Family', 'AMD Ryzen or Intel N-series']]) : p)) };

const UM790: HardwareProfile = {
  id: 'minisforum-um790-pro',
  name: 'Minisforum UM790 Pro',
  vendor: 'Minisforum',
  series: 'minisforum',
  archetype: 'minipc',
  assembly: 'minipc',
  layout: nucLike(130, 52, 126, { cpu: [15, -5], fan: [15, -5, 26], ram: [-25, 32], m2: [[-20, -30, 'x'], [-20, -4, 'x']], rj45: [-25], power: 'barrel' }),
  parts: [cpuPart('Processor', [['Family', 'AMD Ryzen 9 7940HS'], ['Cores', '8 cores, 16 threads']]), ramPart(2, 'DDR5-5600', '64 GB'), nvmePart(2, '2 × M.2 2280 PCIe 4.0'), nicPart(1, '2.5 GbE (Intel i226-V)'), fanPart(1, 'Top-down fan, vapour chamber'), powerPart('19 V barrel')],
};
const MS01: HardwareProfile = {
  id: 'minisforum-ms-01',
  name: 'Minisforum MS-01',
  vendor: 'Minisforum',
  series: 'minisforum',
  archetype: 'minipc',
  assembly: 'minipc',
  layout: nucLike(196, 48, 189, { cpu: [30, 20], fan: [30, 20, 26], ram: [40, 50], m2: [[-50, -40, 'x'], [-50, -10, 'x'], [-50, 20, 'x']], rj45: [52, 72], sfp: [10, 30], pcie: -50, power: 'barrel', powerX: 90 }),
  parts: [
    cpuPart('Processor', [['Family', 'Intel Core i9-13900H / i9-12900H / i5-12600H']]),
    ramPart(2, 'DDR5-5200', '64 GB'),
    nvmePart(3, 'M.2 2280: PCIe 4.0 ×4, 3.0 ×4, 3.0 ×2 (or U.2)'),
    nicPart(2, '2 × 2.5 GbE (Intel i226)'),
    { id: 'sfp', kind: 'nic', label: '10G SFP+ ports', count: 2, specs: [['Ports', '2 × 10 GbE SFP+'], ['Controller', 'Intel X710']] },
    { id: 'pcie', kind: 'expansion', label: 'PCIe slot', specs: [['Slot', 'PCIe 4.0 ×8 (×16 physical), half height, single slot']] },
    fanPart(1, 'Top-down fans'),
    powerPart('19 V barrel, 180 W adapter'),
  ],
};
const MINISFORUM_SERIES: HardwareProfile = { ...UM790, id: 'minisforum', name: 'Minisforum mini PC', parts: UM790.parts.map((p) => (p.id === 'cpu' ? cpuPart('Processor', [['Family', 'AMD Ryzen or Intel Core (mobile)']]) : p)) };

// ---------- Apple Mac mini ----------

const MAC_IO_M1: Io[] = [
  { part: 'tb', x: 30, w: 9, h: 3.5, face: 'rear' },
  { part: 'tb', x: 15, w: 9, h: 3.5, face: 'rear' },
  { part: 'hdmi', x: -5, w: 15, h: 6, face: 'rear' },
  { part: 'usb', x: -30, w: 13, h: 5.6, face: 'rear' },
  { part: 'usb', x: -48, w: 13, h: 5.6, face: 'rear' },
];
const MAC_LAYOUT_M1: MiniPcLayout = { kind: 'minipc', W: 197, H: 36, D: 197, cooler: 'soc', cpu: [0, 30], fan: [-20, -45, 38], ram: null, m2: [], rj45: [60], nicChip: false, power: 'internal', psu: [65, -40, 50, 70], frontUsb: 0, ssd: [[50, 40], [50, 60]], io: MAC_IO_M1 };
const MAC_LAYOUT_M4: MiniPcLayout = {
  kind: 'minipc',
  W: 127,
  H: 50,
  D: 127,
  cooler: 'soc',
  cpu: [0, 22],
  fan: [-5, -28, 20],
  ram: null,
  m2: [],
  rj45: [40],
  nicChip: false,
  power: 'internal',
  powerX: -45,
  psu: [-41.5, 30, 37, 50],
  frontUsb: 0,
  ssd: [[45, 30]],
  io: [
    { part: 'tb', x: 20, w: 9, h: 3.5, face: 'rear' },
    { part: 'tb', x: 8, w: 9, h: 3.5, face: 'rear' },
    { part: 'tb', x: -4, w: 9, h: 3.5, face: 'rear' },
    { part: 'hdmi', x: -20, w: 15, h: 6, face: 'rear' },
    { part: 'usbc', x: -10, w: 9, h: 3.5, face: 'front' },
    { part: 'usbc', x: 2, w: 9, h: 3.5, face: 'front' },
  ],
};

const macMini = (id: string, chip: string, year: string, cpu: string, gpu: string, mem: string, tb: number, layout: MiniPcLayout): HardwareProfile => ({
  id,
  name: `Apple Mac mini (${chip}, ${year})`,
  vendor: 'Apple',
  series: 'mac-mini',
  archetype: 'minipc',
  assembly: 'minipc',
  layout,
  parts: [
    cpuPart(`Apple ${chip}`, [['CPU', cpu], ['GPU', gpu], ['Memory', `${mem} unified, in the package`]]),
    { id: 'ssd', kind: 'storage', label: 'Internal SSD', count: layout.ssd?.length ?? 1, specs: [['Type', 'Soldered NAND, Apple controller']] },
    nicPart(1, '1 GbE (10 GbE option)'),
    { id: 'tb', kind: 'expansion', label: chip === 'M4' ? 'Thunderbolt 4 ports' : 'Thunderbolt / USB 4 ports', count: tb, specs: [['Ports', `${tb} × USB-C`]] },
    { id: 'hdmi', kind: 'expansion', label: 'HDMI', specs: [['Output', chip === 'M1' ? 'HDMI 2.0' : 'HDMI 2.1']] },
    ...(chip === 'M4' ? [{ id: 'usbc', kind: 'expansion', label: 'Front USB-C', count: 2, specs: [['Ports', '2 × USB 3, 10 Gbit/s']] } satisfies PartDef] : [{ id: 'usb', kind: 'expansion', label: 'USB-A ports', count: 2, specs: [['Ports', '2 × USB-A']] } satisfies PartDef]),
    fanPart(1, 'Centrifugal'),
    powerPart('Internal power supply, AC inlet'),
  ],
});
const MAC_MINI_M1 = macMini('apple-mac-mini-m1', 'M1', '2020', '8 cores (4 performance, 4 efficiency)', '8-core', '8 or 16 GB LPDDR4X', 2, MAC_LAYOUT_M1);
const MAC_MINI_M2 = macMini('apple-mac-mini-m2', 'M2', '2023', '8 cores (4 performance, 4 efficiency)', '10-core', '8, 16 or 24 GB LPDDR5', 2, MAC_LAYOUT_M1);
const MAC_MINI_M2PRO = macMini('apple-mac-mini-m2-pro', 'M2 Pro', '2023', '10 or 12 cores', '16 or 19-core', '16 or 32 GB LPDDR5', 4, { ...MAC_LAYOUT_M1, io: [...[44, 32, 20, 8].map((x): Io => ({ part: 'tb', x, w: 9, h: 3.5, face: 'rear' })), ...MAC_IO_M1.filter((i) => i.part !== 'tb')] });
const MAC_MINI_M4 = macMini('apple-mac-mini-m4', 'M4', '2024', '10 cores (4 performance, 6 efficiency)', '10-core', '16, 24 or 32 GB LPDDR5X', 3, MAC_LAYOUT_M4);
const MAC_MINI_SERIES: HardwareProfile = { ...MAC_MINI_M1, id: 'mac-mini', name: 'Apple Mac mini', parts: MAC_MINI_M1.parts.map((p) => (p.id === 'cpu' ? cpuPart('Apple silicon', [['Family', 'Apple M-series']]) : p)) };

export const MINIPC_GENERIC_BASE = OPTIPLEX_MICRO;

const SAMPLE_NUCS = [8, 11, 13, 14].map((g) => nucProfile(g, `NUC${g}`));

export const MINIPC_PROFILES = [M720Q, M920Q, M75Q, LENOVO_TINY_SERIES, OPTIPLEX_MICRO, OPTIPLEX_3060, OPTIPLEX_3070, OPTIPLEX_5070, OPTIPLEX_7090, OPTIPLEX_7010, ELITEDESK_G4, ELITEDESK_G5, ELITEDESK_G6, HP_MINI_SERIES, ...SAMPLE_NUCS, NUC_SERIES, SER5, SER6, SER7, EQ12, BEELINK_SERIES, UM790, MS01, MINISFORUM_SERIES, MAC_MINI_M1, MAC_MINI_M2, MAC_MINI_M2PRO, MAC_MINI_M4, MAC_MINI_SERIES];

type Rule = { test: RegExp; profile: HardwareProfile | ((m: RegExpExecArray) => HardwareProfile) };

export const MINIPC_EXACT: Rule[] = [
  { test: /\bm720q\b/i, profile: M720Q },
  { test: /\bm920q\b/i, profile: M920Q },
  { test: /\bm75q\b/i, profile: M75Q },
  { test: /optiplex\s+(micro\s+)?3060\b/i, profile: OPTIPLEX_3060 },
  { test: /optiplex\s+(micro\s+)?3070\b/i, profile: OPTIPLEX_3070 },
  { test: /optiplex\s+(micro\s+)?5070\b/i, profile: OPTIPLEX_5070 },
  { test: /optiplex\s+(micro\s+)?7090\b/i, profile: OPTIPLEX_7090 },
  { test: /optiplex\s+(micro\s+(plus\s+)?)?7010\b/i, profile: OPTIPLEX_7010 },
  { test: /optiplex\s+\d{4}\s+(micro|mff)|optiplex\s+micro/i, profile: OPTIPLEX_MICRO },
  { test: /(elitedesk|prodesk)\s+\d{3}\s+g4\b/i, profile: ELITEDESK_G4 },
  { test: /(elitedesk|prodesk)\s+\d{3}\s+g5\b/i, profile: ELITEDESK_G5 },
  { test: /(elitedesk|prodesk)\s+\d{3}\s+g6\b/i, profile: ELITEDESK_G6 },
  // NUC8i5BEH, NUC11PAHi5, NUC13ANHi7, "NUC 14 Pro" …
  { test: /\bnuc\s*(\d{1,2})(?=[a-z\s]|$)/i, profile: (m) => nucProfile(Number(m[1]), m[0]) },
  { test: /\bser\s*5\b/i, profile: SER5 },
  { test: /\bser\s*6\b/i, profile: SER6 },
  { test: /\bser\s*7\b/i, profile: SER7 },
  { test: /\beq\s*12\b/i, profile: EQ12 },
  { test: /\bum790\b/i, profile: UM790 },
  { test: /\bms-?01\b/i, profile: MS01 },
  // macOS reports model identifiers; Asahi Linux reports "Apple Mac mini (M1, 2020)".
  { test: /macmini9,1|mac mini \(m1/i, profile: MAC_MINI_M1 },
  { test: /mac14,3\b|mac mini \(m2,/i, profile: MAC_MINI_M2 },
  { test: /mac14,12\b|mac mini \(m2 pro/i, profile: MAC_MINI_M2PRO },
  { test: /mac16,1[01]\b|mac mini \(m4/i, profile: MAC_MINI_M4 },
];

export const MINIPC_SERIES: Rule[] = [
  { test: /thinkcentre|\bm\d{2,3}q\b/i, profile: LENOVO_TINY_SERIES },
  { test: /optiplex/i, profile: OPTIPLEX_MICRO },
  { test: /elitedesk|prodesk/i, profile: HP_MINI_SERIES },
  { test: /\bnuc\b/i, profile: NUC_SERIES },
  { test: /beelink|\bazw\b/i, profile: BEELINK_SERIES },
  { test: /minisforum|\bum\d{3}\b/i, profile: MINISFORUM_SERIES },
  { test: /mac ?mini|macmini/i, profile: MAC_MINI_SERIES },
];
