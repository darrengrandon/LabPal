import type { HardwareProfile, NasLayout, PartDef } from '../profile';
import { fanPart } from '../profile';

/**
 * NAS appliances and NAS tower builds: bay count and orientation, front LEDs, rear fans.
 * Sizes are the published width × height × depth.
 */

type Opts = { cpu: string; cpuSpecs: [string, string][]; ram: string; ramSlots: number; bays: number; bayNote?: string; nics: number; nicNote: string; fans: number; fanNote: string; m2: number; pcie?: string };

function nasParts(o: Opts): PartDef[] {
  return [
    { id: 'cpu', kind: 'cpu', label: o.cpu, specs: o.cpuSpecs },
    { id: 'ram', kind: 'ram', label: 'Memory', count: o.ramSlots, specs: [['Memory', o.ram]] },
    { id: 'bays', kind: 'storage', label: 'Drive bays', count: o.bays, specs: [['Bays', o.bayNote ?? `${o.bays} × 3.5″ / 2.5″ SATA`]] },
    ...(o.m2 ? [{ id: 'nvme', kind: 'storage', label: 'M.2 slots', count: o.m2, specs: [['Slots', `${o.m2} × M.2 2280 NVMe (cache or pool)`]] } satisfies PartDef] : []),
    { id: 'nic', kind: 'nic', label: 'Ethernet', count: o.nics, specs: [['Ports', o.nicNote]] },
    fanPart(o.fans, o.fanNote),
    ...(o.pcie ? [{ id: 'pcie', kind: 'expansion', label: 'PCIe slot', specs: [['Slot', o.pcie]] } satisfies PartDef] : []),
  ];
}

const nas = (id: string, name: string, vendor: string, series: string, layout: NasLayout, o: Opts): HardwareProfile => ({ id, name, vendor, series, archetype: 'nas', assembly: 'nas', layout, parts: nasParts(o) });

const vertical = (W: number, H: number, D: number, fanMm: NasLayout['fanMm'], m2: number): NasLayout => ({ kind: 'nas', W, H, D, orientation: 'vertical', fanMm, m2 });

// ---------- Synology ----------

const SYN = 'synology-nas';
const DS220 = nas('synology-ds220plus', 'Synology DS220+', 'Synology', SYN, vertical(108, 165, 232.2, 92, 0), { cpu: 'Intel Celeron J4025', cpuSpecs: [['Cores', '2 cores, 2.0–2.9 GHz']], ram: '2 GB DDR4 onboard + 1 slot (6 GB max)', ramSlots: 1, bays: 2, nics: 2, nicNote: '2 × 1 GbE', fans: 1, fanNote: '92 mm, rear', m2: 0 });
const DS423 = nas('synology-ds423plus', 'Synology DS423+', 'Synology', SYN, vertical(199, 166, 223, 92, 2), { cpu: 'Intel Celeron J4125', cpuSpecs: [['Cores', '4 cores, 2.0–2.7 GHz']], ram: '2 GB DDR4 onboard + 1 slot (6 GB max)', ramSlots: 1, bays: 4, nics: 2, nicNote: '2 × 1 GbE', fans: 2, fanNote: '92 mm, rear', m2: 2 });
export const DS923 = nas('synology-ds923plus', 'Synology DS923+', 'Synology', SYN, vertical(199, 166, 223, 92, 2), { cpu: 'AMD Ryzen R1600', cpuSpecs: [['Cores', '2 cores, 4 threads']], ram: 'DDR4 ECC SO-DIMM, 4 GB (32 GB max)', ramSlots: 2, bays: 4, nics: 2, nicNote: '2 × 1 GbE, 10 GbE via the PCIe slot', fans: 2, fanNote: '92 mm, rear', m2: 2, pcie: '1 × Gen3 ×2 (E10G22-T1-Mini)' });
const DS1522 = nas('synology-ds1522plus', 'Synology DS1522+', 'Synology', SYN, vertical(248, 166, 223, 92, 2), { cpu: 'AMD Ryzen R1600', cpuSpecs: [['Cores', '2 cores, 4 threads']], ram: 'DDR4 ECC SO-DIMM, 8 GB (32 GB max)', ramSlots: 2, bays: 5, nics: 4, nicNote: '4 × 1 GbE, 10 GbE via the PCIe slot', fans: 2, fanNote: '92 mm, rear', m2: 2, pcie: '1 × Gen3 ×2 (E10G22-T1-Mini)' });
const DS1821 = nas('synology-ds1821plus', 'Synology DS1821+', 'Synology', SYN, vertical(343, 166, 243, 120, 2), { cpu: 'AMD Ryzen V1500B', cpuSpecs: [['Cores', '4 cores, 8 threads, 2.2 GHz']], ram: 'DDR4 ECC SO-DIMM, 4 GB (32 GB max)', ramSlots: 2, bays: 8, nics: 4, nicNote: '4 × 1 GbE', fans: 2, fanNote: '120 mm, rear', m2: 2, pcie: '1 × Gen3 ×8' });
export const SYNOLOGY_SERIES: HardwareProfile = nas('synology-nas', 'Synology NAS', 'Synology', SYN, vertical(199, 166, 223, 92, 0), { cpu: 'Processor', cpuSpecs: [['Family', 'Model dependent']], ram: 'Model dependent', ramSlots: 2, bays: 4, bayNote: 'Model dependent', nics: 2, nicNote: '1 GbE', fans: 2, fanNote: '92 mm, rear', m2: 0 });

// ---------- QNAP TS-x53D / TS-x64 (x = bays) ----------

export function qnapProfile(bays: number, line: '53' | '64'): HardwareProfile {
  const W = Math.max(102, 28 + bays * 39 + 12);
  const x64 = line === '64';
  return nas(`qnap-ts-${bays}${line}`, `QNAP TS-${bays}${line}${x64 ? '' : 'D'}`, 'QNAP', 'qnap', vertical(W, 168, 226, bays >= 4 ? 120 : 92, x64 ? 2 : 0), {
    cpu: x64 ? 'Intel Celeron N5095 / N5105' : 'Intel Celeron J4125',
    cpuSpecs: [['Cores', x64 ? '4 cores, up to 2.9 GHz' : '4 cores, up to 2.7 GHz']],
    ram: x64 ? 'DDR4 SO-DIMM, 2 slots (16 GB max)' : 'DDR4 SO-DIMM, 2 slots (8 GB max)',
    ramSlots: 2,
    bays,
    nics: 2,
    nicNote: '2 × 2.5 GbE',
    fans: bays >= 6 ? 2 : 1,
    fanNote: `${bays >= 4 ? 120 : 92} mm, rear`,
    m2: x64 ? 2 : 0,
    ...(bays >= 4 ? { pcie: x64 ? '1 × Gen3 ×2' : '1 × Gen2 ×4' } : {}),
  });
}
const QNAP_SERIES: HardwareProfile = { ...qnapProfile(4, '53'), id: 'qnap', name: 'QNAP NAS', parts: qnapProfile(4, '53').parts.map((p) => (p.id === 'cpu' ? { ...p, label: 'Processor', specs: [['Family', 'Model dependent']] } : p)) };

// ---------- iXsystems TrueNAS Mini ----------

const horizontal = (W: number, H: number, D: number, columns: number, fanMm: NasLayout['fanMm'], m2: number): NasLayout => ({ kind: 'nas', W, H, D, orientation: 'horizontal', columns, fanMm, m2 });
const MINI_X = nas('truenas-mini-x', 'TrueNAS Mini X+', 'iXsystems', 'truenas-mini', horizontal(240, 250, 270, 1, 120, 0), { cpu: 'Intel Atom C3758', cpuSpecs: [['Cores', '8 cores, 2.2 GHz']], ram: 'DDR4 ECC, up to 64 GB', ramSlots: 2, bays: 5, bayNote: '5 × 3.5″ hot-swap, plus 2 × 2.5″ inside', nics: 2, nicNote: '2 × 10 GbE (X+), IPMI', fans: 1, fanNote: '120 mm, rear', m2: 0 });
const MINI_XL = nas('truenas-mini-xl', 'TrueNAS Mini XL+', 'iXsystems', 'truenas-mini', horizontal(240, 340, 290, 1, 120, 0), { cpu: 'Intel Atom C3758', cpuSpecs: [['Cores', '8 cores, 2.2 GHz']], ram: 'DDR4 ECC, up to 64 GB', ramSlots: 2, bays: 8, bayNote: '8 × 3.5″ hot-swap, plus 1 × 2.5″', nics: 2, nicNote: '2 × 10 GbE, IPMI', fans: 2, fanNote: '120 mm, rear', m2: 0 });

// ---------- Fractal Design Node builds ----------

const NODE304 = nas('fractal-node-304', 'Fractal Design Node 304 build', 'Fractal Design', 'fractal-node', horizontal(250, 210, 374, 2, 140, 1), { cpu: 'Processor', cpuSpecs: [['Board', 'Mini-ITX']], ram: '2 × DIMM (board dependent)', ramSlots: 2, bays: 6, bayNote: '6 × 3.5″ / 2.5″ in three removable brackets', nics: 1, nicNote: 'Onboard', fans: 1, fanNote: '140 mm rear, plus 2 × 92 mm front', m2: 1 });
const NODE804 = nas('fractal-node-804', 'Fractal Design Node 804 build', 'Fractal Design', 'fractal-node', horizontal(344, 307, 389, 2, 120, 1), { cpu: 'Processor', cpuSpecs: [['Board', 'Micro-ATX']], ram: '4 × DIMM (board dependent)', ramSlots: 2, bays: 8, bayNote: '8 × 3.5″ in the drive chamber (10 with the floor mounts)', nics: 1, nicNote: 'Onboard', fans: 2, fanNote: '120 mm', m2: 1 });

export const NAS_PROFILES: HardwareProfile[] = [DS220, DS423, DS923, DS1522, DS1821, SYNOLOGY_SERIES, ...[2, 4, 6].flatMap((b) => [qnapProfile(b, '53'), qnapProfile(b, '64')]), QNAP_SERIES, MINI_X, MINI_XL, NODE304, NODE804];

type Rule = { test: RegExp; profile: HardwareProfile | ((m: RegExpExecArray) => HardwareProfile | null) };

export const NAS_EXACT: Rule[] = [
  { test: /ds220\+/i, profile: DS220 },
  { test: /ds423\+/i, profile: DS423 },
  { test: /ds923\+/i, profile: DS923 },
  { test: /ds1522\+/i, profile: DS1522 },
  { test: /ds1821\+/i, profile: DS1821 },
  { test: /\bts-?([2-9])(53|64)d?\b/i, profile: (m) => qnapProfile(Number(m[1]), m[2] as '53' | '64') },
  { test: /mini\s*x\+?(?!l)\b|mini-x/i, profile: MINI_X },
  { test: /mini\s*xl\+?/i, profile: MINI_XL },
  { test: /node\s*304/i, profile: NODE304 },
  { test: /node\s*804/i, profile: NODE804 },
];

export const NAS_SERIES: Rule[] = [
  { test: /synology|\bds\d{3,4}\+?/i, profile: SYNOLOGY_SERIES },
  { test: /qnap|\bts-\d{3}/i, profile: QNAP_SERIES },
  { test: /truenas|ixsystems/i, profile: MINI_X },
];
