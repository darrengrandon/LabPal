import type { Archetype } from '../../types';
import type { HardwareProfile, PartDef, SwitchLayout } from '../profile';

/**
 * Switches and gateways: port counts, uplink cages, PoE and front displays as published.
 * TP-Link Omada and Netgear model numbers encode their ports, so any model in those families is
 * matched exactly by parsing its number.
 */

const RACK = (D: number, more: Partial<SwitchLayout> = {}): SwitchLayout => ({ kind: 'switch', W: 442.4, H: 43.7, D, psu: true, fan: true, ...more });
const DESK = (W: number, D: number, H: number, more: Partial<SwitchLayout> = {}): SwitchLayout => ({ kind: 'switch', W, H, D, psu: false, fan: false, ...more });

type Opts = { rj45: number; speed?: string; poe?: string; sfp: number; sfpKind: 'SFP' | 'SFP+' | 'SFP28'; budget?: string; mgmt: string; power?: string };

function switchParts(o: Opts): PartDef[] {
  const out: PartDef[] = [];
  if (o.rj45) out.push({ id: 'ports', kind: 'nic', label: 'RJ45 ports', count: o.rj45, specs: [['Ports', `${o.rj45} × ${o.speed ?? '1 GbE'}`], ...(o.poe ? ([['PoE', o.poe]] as [string, string][]) : [])] });
  if (o.sfp) out.push({ id: 'sfp', kind: 'nic', label: `${o.sfpKind} ${o.rj45 ? 'uplinks' : 'ports'}`, count: o.sfp, specs: [['Ports', `${o.sfp} × ${o.sfpKind === 'SFP' ? '1G SFP' : o.sfpKind === 'SFP+' ? '10G SFP+' : '25G SFP28'}`]] });
  if (o.budget) out.push({ id: 'poe', kind: 'power', label: 'PoE budget', specs: [['Total', o.budget]] });
  else out.push({ id: 'power', kind: 'power', label: 'Power', specs: [['Input', o.power ?? 'Internal PSU']] });
  out.push({ id: 'mgmt', kind: 'management', label: 'Management', specs: [['Managed by', o.mgmt]] });
  return out;
}

const sw = (id: string, name: string, vendor: string, series: string, layout: SwitchLayout, o: Opts, extra: PartDef[] = []): HardwareProfile => ({ id, name, vendor, series, archetype: 'switch', assembly: 'switch', layout, parts: [...switchParts(o), ...extra] });

const lcdPart: PartDef = { id: 'lcd', kind: 'management', label: 'Front touchscreen', specs: [['Size', '1.3″'], ['Shows', 'Status, port activity, IP']] };

// ---------- Ubiquiti UniFi ----------

const UNIFI = 'UniFi Network';
const USW16 = sw('unifi-usw-16-poe', 'UniFi Switch 16 PoE', 'Ubiquiti', 'unifi-switch', RACK(200, { fan: false }), { rj45: 16, poe: '8 × PoE+ (802.3at)', sfp: 2, sfpKind: 'SFP', budget: '42 W', mgmt: UNIFI });
export const USW24POE = sw('unifi-usw-24-poe', 'UniFi Switch 24 PoE', 'Ubiquiti', 'unifi-switch', RACK(285.6), { rj45: 24, poe: '16 × PoE+ (802.3at)', sfp: 2, sfpKind: 'SFP', budget: '95 W', mgmt: UNIFI });
const USW48 = sw('unifi-usw-48-poe', 'UniFi Switch 48 PoE', 'Ubiquiti', 'unifi-switch', RACK(285.6, { lcd: true }), { rj45: 48, poe: '32 × PoE+ (802.3at)', sfp: 4, sfpKind: 'SFP', budget: '195 W', mgmt: UNIFI }, [lcdPart]);
const USW_AGG = sw('unifi-usw-aggregation', 'UniFi Switch Aggregation', 'Ubiquiti', 'unifi-switch', RACK(200, { fan: false }), { rj45: 0, sfp: 8, sfpKind: 'SFP+', mgmt: UNIFI });
const gateway = (id: string, name: string, poe: string | undefined, wan: string, ssd: boolean): HardwareProfile =>
  sw(id, name, 'Ubiquiti', 'unifi-gateway', RACK(285.6, { lcd: true, bay: true }), { rj45: 9, speed: `1 GbE (8 LAN, 1 WAN${wan === '2.5 GbE' ? ' at 2.5 GbE' : ''})`, ...(poe ? { poe } : {}), sfp: 2, sfpKind: 'SFP+', mgmt: 'UniFi OS' }, [
    { id: 'cpu', kind: 'cpu', label: 'Processor', specs: [['CPU', 'Quad-core Arm Cortex-A57, 1.7 GHz'], ['Memory', '4 GB DDR4']] },
    { id: 'bays', kind: 'storage', label: 'Drive bay', count: 1, specs: [['Bay', '1 × 3.5″ HDD (UniFi Protect)'], ...(ssd ? ([['Internal', '128 GB SSD']] as [string, string][]) : [])] },
    lcdPart,
  ]);
const UDM_PRO = gateway('unifi-udm-pro', 'UniFi Dream Machine Pro', undefined, '1 GbE', false);
const UDM_SE = gateway('unifi-udm-se', 'UniFi Dream Machine SE', '2 × PoE+, 6 × PoE', '2.5 GbE', true);
export const UNIFI_SERIES: HardwareProfile = sw('unifi-switch', 'UniFi switch', 'Ubiquiti', 'unifi-switch', RACK(285.6), { rj45: 24, speed: 'GbE (model dependent)', sfp: 2, sfpKind: 'SFP', mgmt: UNIFI });

// ---------- MikroTik ----------

const ROS = 'RouterOS / SwOS';
const CRS305 = sw('mikrotik-crs305', 'MikroTik CRS305-1G-4S+IN', 'MikroTik', 'mikrotik-crs', DESK(114, 138, 28), { rj45: 1, speed: '1 GbE (management, PoE-in)', sfp: 4, sfpKind: 'SFP+', mgmt: ROS, power: 'DC jack or PoE-in' });
const CRS309 = sw('mikrotik-crs309', 'MikroTik CRS309-1G-8S+IN', 'MikroTik', 'mikrotik-crs', DESK(272, 195, 44), { rj45: 1, speed: '1 GbE (management, PoE-in)', sfp: 8, sfpKind: 'SFP+', mgmt: ROS, power: 'Dual DC: jack and PoE-in' });
const CRS326 = sw('mikrotik-crs326', 'MikroTik CRS326-24G-2S+RM', 'MikroTik', 'mikrotik-crs', RACK(147, { W: 443, fan: false }), { rj45: 24, sfp: 2, sfpKind: 'SFP+', mgmt: ROS });
const CRS328 = sw('mikrotik-crs328', 'MikroTik CRS328-24P-4S+RM', 'MikroTik', 'mikrotik-crs', RACK(305, { W: 443 }), { rj45: 24, poe: '24 × PoE / PoE+ out', sfp: 4, sfpKind: 'SFP+', budget: '500 W', mgmt: ROS });
const MIKROTIK_SERIES = sw('mikrotik-crs', 'MikroTik Cloud Router Switch', 'MikroTik', 'mikrotik-crs', RACK(200, { W: 443, fan: false }), { rj45: 24, speed: 'GbE (model dependent)', sfp: 2, sfpKind: 'SFP+', mgmt: ROS });

// ---------- TP-Link Omada (TL-S[G|X] <series><SFP><ports>[X|P|MP|F…]) ----------

export function omadaProfile(model: string): HardwareProfile | null {
  const m = /\b(?:tl-)?s([gx])(\d)(\d)(\d{2})([a-z]*)(?:-m2)?\b/i.exec(model);
  if (!m) return null;
  const tenGig = m[1]!.toLowerCase() === 'x';
  const uplinks = Number(m[3]);
  const total = Number(m[4]);
  const suffix = m[5]!.toUpperCase();
  const fibre = suffix.includes('F');
  if (!total || uplinks > total) return null;
  const sfp = fibre ? total : uplinks;
  const rj45 = fibre ? 0 : total - uplinks;
  const poe = /P/.test(suffix);
  const plus = tenGig || suffix.includes('X');
  const name = `TP-Link ${m[0].toUpperCase().startsWith('TL-') ? m[0].toUpperCase() : `TL-${m[0].toUpperCase()}`}`;
  const rack = total >= 16;
  return sw(`tplink-${m[0].toLowerCase().replace(/^tl-/, '')}`, name, 'TP-Link', 'tplink-omada', rack ? RACK(220, { W: 440, H: 44, fan: poe }) : DESK(209, 126, 26), {
    rj45,
    speed: suffix.includes('H') || tenGig ? (tenGig ? '10 GbE' : '2.5 GbE') : '1 GbE',
    ...(poe ? { poe: 'PoE+ (802.3at) on RJ45 ports' } : {}),
    sfp,
    sfpKind: plus ? 'SFP+' : 'SFP',
    mgmt: 'Omada SDN or web UI',
    ...(rack ? {} : { power: 'External adapter' }),
  });
}
const OMADA_SERIES: HardwareProfile = { ...omadaProfile('TL-SG3428')!, id: 'tplink-omada', name: 'TP-Link Omada switch' };

// ---------- Netgear managed (GS<series><ports><T|TP|TPP|E|EP>) ----------

export function netgearProfile(model: string): HardwareProfile | null {
  const m = /\b(gs|ms|xs)(\d)(\d{2})(tpp|tp|t|ep|e|pe|pp)?\b/i.exec(model);
  if (!m || !m[4]) return null;
  const total = Number(m[3]);
  if (!total) return null;
  const sfp = total === 10 ? 2 : total === 28 || total === 52 ? 4 : total === 24 || total === 26 ? 2 : 0;
  const rj45 = total === 24 ? 24 : total - sfp;
  const suffix = m[4].toUpperCase();
  const poe = suffix.includes('P');
  const prefix = m[1]!.toUpperCase();
  const rack = rj45 >= 16;
  return sw(`netgear-${m[0].toLowerCase()}`, `Netgear ${m[0].toUpperCase()}`, 'Netgear', 'netgear-managed', rack ? RACK(204, { W: 440, H: 43, fan: poe }) : DESK(158 + (sfp ? 78 : 0), 101, 27), {
    rj45,
    speed: prefix === 'XS' ? '10 GbE' : prefix === 'MS' ? '2.5 GbE' : '1 GbE',
    ...(poe ? { poe: suffix === 'TPP' || suffix === 'PP' ? 'PoE+ on all RJ45 ports, higher budget' : 'PoE / PoE+ on RJ45 ports' } : {}),
    sfp,
    sfpKind: prefix === 'XS' ? 'SFP+' : 'SFP',
    mgmt: suffix.startsWith('E') ? 'Plus web UI (unmanaged plus)' : 'Smart managed web UI, Insight',
    ...(rack ? {} : { power: 'External adapter' }),
  });
}
const NETGEAR_SERIES: HardwareProfile = { ...netgearProfile('GS724T')!, id: 'netgear-managed', name: 'Netgear managed switch' };

export const SWITCH_GENERIC = (): HardwareProfile => ({ ...sw('switch-generic', 'Network switch', '', '', RACK(285.6), { rj45: 24, speed: 'GbE (model dependent)', sfp: 2, sfpKind: 'SFP', mgmt: 'Web UI or CLI' }), series: null });

export const NETWORK_PROFILES: HardwareProfile[] = [
  USW16, USW24POE, USW48, USW_AGG, UDM_PRO, UDM_SE, UNIFI_SERIES,
  CRS305, CRS309, CRS326, CRS328, MIKROTIK_SERIES,
  ...['TL-SG3428X', 'TL-SG2428P', 'TL-SG3210', 'TL-SX3008F', 'TL-SG3452'].map((m) => omadaProfile(m)!), OMADA_SERIES,
  ...['GS108T', 'GS110TP', 'GS724T', 'GS728TP', 'GS752TP'].map((m) => netgearProfile(m)!), NETGEAR_SERIES,
];

const SWITCH_SERIES_IDS = new Set(['unifi-switch', 'mikrotik-crs', 'tplink-omada', 'netgear-managed']);
const EXACT_SWITCHES = NETWORK_PROFILES.filter((p) => !SWITCH_SERIES_IDS.has(p.id));

/** Selectable exact switch/gateway models for Settings overrides (excludes series fallbacks). */
export const SWITCH_MODEL_OPTIONS: { id: string; name: string; vendor: string }[] = EXACT_SWITCHES.map(({ id, name, vendor }) => ({ id, name, vendor }));

export function switchProfileById(id: string | null | undefined): HardwareProfile | null {
  if (!id) return null;
  return EXACT_SWITCHES.find((p) => p.id === id) ?? null;
}

type Rule = { test: RegExp; profile: HardwareProfile | ((m: RegExpExecArray, a: Archetype, model: string) => HardwareProfile | null) };

export const NETWORK_EXACT: Rule[] = [
  { test: /usw[- ]?16[- ]?poe|switch 16 poe/i, profile: USW16 },
  { test: /usw[- ]?24[- ]?poe|switch 24 poe/i, profile: USW24POE },
  { test: /usw[- ]?48[- ]?poe|switch 48 poe/i, profile: USW48 },
  { test: /usw[- ]?aggregation|switch aggregation/i, profile: USW_AGG },
  { test: /\budm[- ]?pro\b(?![- ]?max)|dream machine pro\b(?! max)/i, profile: UDM_PRO },
  { test: /\budm[- ]?se\b|dream machine se\b|special edition/i, profile: UDM_SE },
  { test: /crs305/i, profile: CRS305 },
  { test: /crs309/i, profile: CRS309 },
  { test: /crs326/i, profile: CRS326 },
  { test: /crs328/i, profile: CRS328 },
  { test: /\b(?:tl-)?s[gx]\d{4}/i, profile: (_m, _a, model) => omadaProfile(model) },
  { test: /\b(gs|ms|xs)\d{3}(tpp|tp|t|ep|e|pe|pp)\b/i, profile: (_m, _a, model) => netgearProfile(model) },
];

export const NETWORK_SERIES: Rule[] = [
  { test: /unifi|\busw[- ]|\budm\b|ubiquiti/i, profile: UNIFI_SERIES },
  { test: /mikrotik|\bcrs\d/i, profile: MIKROTIK_SERIES },
  { test: /omada|tp-?link/i, profile: OMADA_SERIES },
  { test: /netgear/i, profile: NETGEAR_SERIES },
];
