import type { Archetype } from '../../types';
import { fanPart, psuPart, type HardwareProfile, type PartDef, type ServerLayout } from '../profile';

/**
 * Rackmount servers. Bay counts are each model's most common homelab configuration (the
 * chassis variant cannot be read from DMI); reported drives still fill the bays they fit.
 */

type Mgmt = { id: 'idrac' | 'ilo' | 'bmc'; label: string };
const IDRAC7: Mgmt = { id: 'idrac', label: 'iDRAC 7' };
const IDRAC8: Mgmt = { id: 'idrac', label: 'iDRAC 8' };
const IDRAC9: Mgmt = { id: 'idrac', label: 'iDRAC 9' };
const ILO4: Mgmt = { id: 'ilo', label: 'iLO 4' };
const ILO5: Mgmt = { id: 'ilo', label: 'iLO 5' };
const IPMI: Mgmt = { id: 'bmc', label: 'IPMI BMC' };

type Opts = { cpus: string; sockets?: 1 | 2; dimms: number; mem: string; bays: number; bayForm: '25' | '35'; baysNote?: string; fans: number; psu: string; nic: string; mgmt: Mgmt | null; lcd?: boolean };

export function serverParts(o: Opts): PartDef[] {
  const sockets = o.sockets ?? 2;
  const form = o.bayForm === '35' ? '3.5″' : '2.5″';
  return [
    { id: 'cpu', kind: 'cpu', label: sockets > 1 ? 'Processors' : 'Processor', count: sockets, specs: [['Sockets', String(sockets)], ['Family', o.cpus]] },
    { id: 'ram', kind: 'ram', label: 'Memory (DIMMs)', count: o.dimms, specs: [['Slots', String(o.dimms)], ['Type', o.mem]] },
    { id: 'bays', kind: 'storage', label: 'Drive bays', count: o.bays, specs: [['Front bays', `${o.bays} × ${form}${o.bayForm === '25' ? ' SFF' : ' LFF'}`], ...(o.baysNote ? ([['Other options', o.baysNote]] as [string, string][]) : [])] },
    { id: 'nic', kind: 'nic', label: 'Network card', specs: [['Ports', o.nic]] },
    fanPart(o.fans, 'Hot-swap'),
    psuPart(2, o.psu),
    ...(o.mgmt ? [{ id: o.mgmt.id, kind: 'management', label: o.mgmt.label, specs: [['Role', 'Out-of-band management'], ['Port', 'Dedicated RJ45']] } satisfies PartDef] : []),
    { id: 'pcie', kind: 'expansion', label: 'PCIe risers', specs: [['Slots', 'Riser dependent']] },
    ...(o.lcd ? [{ id: 'lcd', kind: 'management', label: 'Front LCD panel', specs: [['Shows', 'Name, IP address, health messages']] } satisfies PartDef] : []),
  ];
}

const layoutFor = (o: Opts): ServerLayout => ({ kind: 'server', bays: o.bays, bayForm: o.bayForm, sockets: o.sockets ?? 2, ...(o.lcd ? { lcd: true } : {}) });

const server = (id: string, name: string, vendor: string, series: string, archetype: Archetype, o: Opts): HardwareProfile => ({ id, name, vendor, series, archetype, assembly: 'server', parts: serverParts(o), layout: layoutFor(o) });

const DDR3 = 'DDR3 RDIMM / LRDIMM';
const DDR4 = 'DDR4 RDIMM / LRDIMM';
const DDR4_3200 = 'DDR4-3200 RDIMM / LRDIMM';
const HOTPLUG = 'Hot-plug, redundant';

// ---------- Dell PowerEdge ----------

const R630 = server('dell-poweredge-r630', 'Dell PowerEdge R630', 'Dell', 'dell-poweredge', 'rack1u', { cpus: 'Intel Xeon E5-2600 v3 / v4', dimms: 24, mem: DDR4, bays: 10, bayForm: '25', baysNote: '8 × 2.5″', fans: 7, psu: HOTPLUG, nic: '4 × 1 GbE or 2 × 10 GbE + 2 × 1 GbE (NDC)', mgmt: IDRAC8 });
export const R640 = server('dell-poweredge-r640', 'Dell PowerEdge R640', 'Dell', 'dell-poweredge', 'rack1u', { cpus: '1st / 2nd gen Intel Xeon Scalable', dimms: 24, mem: DDR4, bays: 10, bayForm: '25', baysNote: '4 × 3.5″ or 8 × 2.5″', fans: 8, psu: HOTPLUG, nic: '4 × 1 GbE or 10 GbE / SFP+', mgmt: IDRAC9 });
const R650 = server('dell-poweredge-r650', 'Dell PowerEdge R650', 'Dell', 'dell-poweredge', 'rack1u', { cpus: '3rd gen Intel Xeon Scalable', dimms: 32, mem: DDR4_3200, bays: 10, bayForm: '25', baysNote: '4 × 3.5″ or 8 × 2.5″', fans: 8, psu: HOTPLUG, nic: 'LOM + OCP 3.0 card', mgmt: IDRAC9 });
const R720 = server('dell-poweredge-r720', 'Dell PowerEdge R720', 'Dell', 'dell-poweredge', 'rack2u', { cpus: 'Intel Xeon E5-2600 / v2', dimms: 24, mem: DDR3, bays: 8, bayForm: '35', baysNote: '16 × 2.5″', fans: 6, psu: HOTPLUG, nic: '4 × 1 GbE or 2 × 10 GbE + 2 × 1 GbE (NDC)', mgmt: IDRAC7, lcd: true });
const R730 = server('dell-poweredge-r730', 'Dell PowerEdge R730', 'Dell', 'dell-poweredge', 'rack2u', { cpus: 'Intel Xeon E5-2600 v3 / v4', dimms: 24, mem: DDR4, bays: 8, bayForm: '35', baysNote: '16 × 2.5″ (R730xd: 12 × 3.5″ or 24 × 2.5″)', fans: 6, psu: HOTPLUG, nic: '4 × 1 GbE or 2 × 10 GbE + 2 × 1 GbE (NDC)', mgmt: IDRAC8, lcd: true });
export const R740 = server('dell-poweredge-r740', 'Dell PowerEdge R740', 'Dell', 'dell-poweredge', 'rack2u', { cpus: '1st / 2nd gen Intel Xeon Scalable', dimms: 24, mem: DDR4, bays: 8, bayForm: '35', baysNote: 'Up to 16 × 2.5″ (R740xd: up to 24)', fans: 6, psu: HOTPLUG, nic: '4 × 1 GbE or 10 GbE / SFP+', mgmt: IDRAC9 });
const R750 = server('dell-poweredge-r750', 'Dell PowerEdge R750', 'Dell', 'dell-poweredge', 'rack2u', { cpus: '3rd gen Intel Xeon Scalable', dimms: 32, mem: DDR4_3200, bays: 12, bayForm: '35', baysNote: '8 × 3.5″, up to 24 × 2.5″', fans: 6, psu: HOTPLUG, nic: 'LOM + OCP 3.0 card', mgmt: IDRAC9 });

export const POWEREDGE_SERIES = (archetype: Archetype): HardwareProfile =>
  server(`dell-poweredge-${archetype}`, 'Dell PowerEdge', 'Dell', 'dell-poweredge', archetype, { cpus: 'Intel Xeon or AMD EPYC', dimms: archetype === 'rack1u' ? 16 : 24, mem: DDR4, bays: archetype === 'rack1u' ? 10 : archetype === 'rack4u' ? 12 : 8, bayForm: archetype === 'rack1u' ? '25' : '35', fans: archetype === 'rack1u' ? 8 : 6, psu: HOTPLUG, nic: 'Model dependent', mgmt: { id: 'idrac', label: 'iDRAC' } });

// ---------- HPE ProLiant ----------

const DL360_G9 = server('hpe-proliant-dl360-gen9', 'HPE ProLiant DL360 Gen9', 'HPE', 'hpe-proliant', 'rack1u', { cpus: 'Intel Xeon E5-2600 v3 / v4', dimms: 24, mem: DDR4, bays: 8, bayForm: '25', baysNote: '10 × 2.5″ or 4 × 3.5″', fans: 7, psu: 'Flexible Slot, hot-plug', nic: '4 × 1 GbE (FlexibleLOM)', mgmt: ILO4 });
const DL360_G10 = server('hpe-proliant-dl360-gen10', 'HPE ProLiant DL360 Gen10', 'HPE', 'hpe-proliant', 'rack1u', { cpus: '1st / 2nd gen Intel Xeon Scalable', dimms: 24, mem: DDR4, bays: 8, bayForm: '25', baysNote: '10 × 2.5″ or 4 × 3.5″', fans: 7, psu: 'Flexible Slot, hot-plug', nic: '4 × 1 GbE or 10 GbE (FlexibleLOM)', mgmt: ILO5 });
const DL380_G9 = server('hpe-proliant-dl380-gen9', 'HPE ProLiant DL380 Gen9', 'HPE', 'hpe-proliant', 'rack2u', { cpus: 'Intel Xeon E5-2600 v3 / v4', dimms: 24, mem: DDR4, bays: 8, bayForm: '25', baysNote: 'Up to 24 × 2.5″ or 12 × 3.5″', fans: 6, psu: 'Flexible Slot, hot-plug', nic: '4 × 1 GbE (FlexibleLOM)', mgmt: ILO4 });
const DL380_G10 = server('hpe-proliant-dl380-gen10', 'HPE ProLiant DL380 Gen10', 'HPE', 'hpe-proliant', 'rack2u', { cpus: '1st / 2nd gen Intel Xeon Scalable', dimms: 24, mem: DDR4, bays: 8, bayForm: '25', baysNote: 'Up to 30 × 2.5″ or 12 × 3.5″', fans: 6, psu: 'Flexible Slot, hot-plug', nic: '4 × 1 GbE or 10 GbE (FlexibleLOM)', mgmt: ILO5 });
const PROLIANT_SERIES = (archetype: Archetype): HardwareProfile =>
  server(`hpe-proliant-${archetype}`, 'HPE ProLiant', 'HPE', 'hpe-proliant', archetype, { cpus: 'Intel Xeon or AMD EPYC', dimms: archetype === 'rack1u' ? 16 : 24, mem: DDR4, bays: 8, bayForm: '25', fans: archetype === 'rack1u' ? 7 : 6, psu: 'Flexible Slot, hot-plug', nic: 'FlexibleLOM', mgmt: { id: 'ilo', label: 'iLO' } });

// ---------- Supermicro ----------

/**
 * Rack units from a Supermicro model number. SuperServer SYS-1xxx / 2xxx / 4xxx give the units in
 * the first digit; the older 5xxx / 6xxx in the third (6018 = 1U, 6028 = 2U, 6048 = 4U); 7xxx and
 * 8xxx are 4U. Chassis CSE-81x = 1U, 82x / 21x = 2U, 83x / 84x = 3U / 4U.
 */
export function supermicroUnits(model: string): 1 | 2 | 4 | null {
  const sys = /\b(?:sys|as|ssg)-?\s*(\d)(\d)(\d)\d/i.exec(model);
  if (sys) {
    const [a, , c] = [Number(sys[1]), Number(sys[2]), Number(sys[3])];
    if (a === 1 || a === 2 || a === 4) return a;
    if (a === 5 || a === 6) return c === 1 || c === 2 ? c : c === 4 ? 4 : null;
    if (a === 7 || a === 8) return 4;
    return null;
  }
  const cse = /\bcse-?\s*(\d)(\d)\d/i.exec(model);
  if (cse) {
    const code = `${cse[1]}${cse[2]}`;
    if (code === '81' || code === '51' || code === '11') return 1;
    if (code === '82' || code === '21' || code === '22') return 2;
    if (code === '83' || code === '84') return 4;
  }
  return null;
}

/** Front bays of a Supermicro chassis code, when the model names one. */
function supermicroBays(model: string, units: 1 | 2 | 4): { bays: number; bayForm: '25' | '35'; note?: string } {
  const cse = /\bcse-?\s*(\d{3})/i.exec(model)?.[1];
  const table: Record<string, { bays: number; bayForm: '25' | '35'; note?: string }> = {
    '813': { bays: 4, bayForm: '35' },
    '815': { bays: 4, bayForm: '35' },
    '819': { bays: 4, bayForm: '35' },
    '113': { bays: 10, bayForm: '25' },
    '116': { bays: 10, bayForm: '25' },
    '825': { bays: 8, bayForm: '35' },
    '826': { bays: 12, bayForm: '35' },
    '829': { bays: 12, bayForm: '35' },
    '213': { bays: 16, bayForm: '25' },
    '216': { bays: 24, bayForm: '25' },
    '836': { bays: 16, bayForm: '35' },
    '846': { bays: 24, bayForm: '35' },
    '847': { bays: 24, bayForm: '35', note: '36 × 3.5″ in all: 24 front, 12 rear' },
  };
  return (cse && table[cse]) || (units === 1 ? { bays: 4, bayForm: '35' } : units === 2 ? { bays: 12, bayForm: '35' } : { bays: 24, bayForm: '35' });
}

const ARCH: Record<1 | 2 | 4, Archetype> = { 1: 'rack1u', 2: 'rack2u', 4: 'rack4u' };
const UNITS: Partial<Record<Archetype, 1 | 2 | 4>> = { rack1u: 1, rack2u: 2, rack4u: 4 };

export function supermicroProfile(model: string, units: 1 | 2 | 4, exact: boolean): HardwareProfile {
  const b = supermicroBays(model, units);
  const code = /\b((?:sys|as|ssg|cse)-?\s*[\w-]+)/i.exec(model)?.[1]?.toUpperCase();
  const o: Opts = { cpus: 'Intel Xeon or AMD EPYC', dimms: units === 1 ? 16 : 24, mem: DDR4, bays: b.bays, bayForm: b.bayForm, ...(b.note ? { baysNote: b.note } : {}), fans: units === 1 ? 6 : 4, psu: 'Redundant, hot-swap', nic: 'Onboard, model dependent', mgmt: IPMI };
  return server(exact && code ? `supermicro-${code.toLowerCase()}` : `supermicro-${units}u`, exact && code ? `Supermicro ${code}` : `Supermicro ${units}U server`, 'Supermicro', 'supermicro', ARCH[units], o);
}

// ---------- whitebox ----------

const whitebox = (archetype: Archetype): HardwareProfile => {
  const u = UNITS[archetype] ?? 2;
  return server(`whitebox-${u}u`, `${u}U rackmount chassis`, '', 'whitebox', archetype, { cpus: 'Desktop or server CPU', sockets: 1, dimms: 4, mem: 'DDR4 / DDR5 DIMM', bays: u === 1 ? 4 : u === 2 ? 8 : 12, bayForm: '35', fans: u === 1 ? 6 : 3, psu: 'ATX or redundant', nic: 'Onboard', mgmt: null });
};

/** Class fallbacks: a plain server of each height, no vendor management. */
export const SERVER_CLASS = (archetype: 'rack1u' | 'rack2u' | 'rack4u', name: string): HardwareProfile => ({
  ...server(`${archetype.replace('rack', 'rack-')}-generic`, name, '', '', archetype, { cpus: 'x86-64', dimms: archetype === 'rack1u' ? 16 : 24, mem: DDR4, bays: archetype === 'rack1u' ? 10 : archetype === 'rack2u' ? 8 : 12, bayForm: archetype === 'rack1u' ? '25' : '35', fans: archetype === 'rack1u' ? 8 : 6, psu: 'Redundant', nic: 'Model dependent', mgmt: null }),
  series: null,
});

export const SERVER_PROFILES: HardwareProfile[] = [
  R630, R640, R650, R720, R730, R740, R750,
  DL360_G9, DL360_G10, DL380_G9, DL380_G10,
  ...(['rack1u', 'rack2u', 'rack4u'] as const).map(POWEREDGE_SERIES),
  ...(['rack1u', 'rack2u', 'rack4u'] as const).map(PROLIANT_SERIES),
  supermicroProfile('Supermicro SYS-6028R-TRT', 2, true),
  supermicroProfile('Supermicro CSE-846', 4, true),
  supermicroProfile('Supermicro SYS-5019S-M', 1, true),
  supermicroProfile('', 1, false),
  supermicroProfile('', 2, false),
  supermicroProfile('', 4, false),
  ...(['rack1u', 'rack2u', 'rack4u'] as const).map(whitebox),
];

type Rule = { test: RegExp; profile: HardwareProfile | ((m: RegExpExecArray, a: Archetype, model: string) => HardwareProfile | null) };

export const SERVER_EXACT: Rule[] = [
  { test: /poweredge r630\b/i, profile: R630 },
  { test: /poweredge r640\b/i, profile: R640 },
  { test: /poweredge r650\b/i, profile: R650 },
  { test: /poweredge r720(xd)?\b/i, profile: R720 },
  { test: /poweredge r730(xd)?\b/i, profile: R730 },
  { test: /poweredge r740(xd)?\b/i, profile: R740 },
  { test: /poweredge r750(xd|xs)?\b/i, profile: R750 },
  { test: /dl360\s*(gen|g)\s*9\b/i, profile: DL360_G9 },
  { test: /dl360\s*(gen|g)\s*10\b/i, profile: DL360_G10 },
  { test: /dl380\s*(gen|g)\s*9\b/i, profile: DL380_G9 },
  { test: /dl380\s*(gen|g)\s*10\b/i, profile: DL380_G10 },
  {
    test: /\b(?:sys|as|ssg|cse)-?\s*\d{3}/i,
    profile: (_m, _a, model) => {
      const u = supermicroUnits(model);
      return u ? supermicroProfile(model, u, true) : null;
    },
  },
];

export const SERVER_SERIES: Rule[] = [
  { test: /poweredge/i, profile: (_m, a) => POWEREDGE_SERIES(a === 'rack1u' || a === 'rack4u' ? a : 'rack2u') },
  { test: /proliant/i, profile: (_m, a) => PROLIANT_SERIES(a === 'rack1u' || a === 'rack4u' ? a : 'rack2u') },
  { test: /supermicro|super server|superserver/i, profile: (_m, a, model) => supermicroProfile(model, UNITS[a] ?? 1, false) },
  { test: /rosewill|\brsv-[lr]\d|silverstone\s+rm|inter-?tech|norco|istarusa|sliger|chenbro/i, profile: (_m, a) => (UNITS[a] ? whitebox(a) : null) },
];
