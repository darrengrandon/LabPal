import type { Archetype } from '../types';
import { fanPart, psuPart, type HardwareProfile, type ResolvedProfile } from './profile';
import { SBC_EXACT, SBC_GENERIC, SBC_PROFILES, SBC_SERIES } from './catalog/sbc';
import { MINIPC_EXACT, MINIPC_GENERIC_BASE, MINIPC_PROFILES, MINIPC_SERIES } from './catalog/minipc';
import { SERVER_CLASS, SERVER_EXACT, SERVER_PROFILES, SERVER_SERIES } from './catalog/servers';
import { NETWORK_EXACT, NETWORK_PROFILES, NETWORK_SERIES, SWITCH_GENERIC } from './catalog/network';
import { NAS_EXACT, NAS_PROFILES, NAS_SERIES, SYNOLOGY_SERIES } from './catalog/nas';

/**
 * Hardware profiles for the 3D Inspector. A host's DMI / device-tree model string (or demo
 * metadata) resolves to the most specific profile in three tiers: exact model → series / family →
 * device class, so every device has an inspectable model. Pure; the procedural 3D assembly is
 * picked by `assembly` and shaped by `layout`.
 *
 * Specs are published, model-level facts. Anything per-unit (installed RAM, drives, cards, live
 * load, temperatures) comes from telemetry at render time, not from here.
 */

export type { Assembly, HardwareProfile, MatchLevel, PartDef, PartKind, ResolvedProfile, Layout } from './profile';
export { PI_PINOUT } from './profile';

// ---------- classes (always available) ----------

const CLASS: Record<Archetype, HardwareProfile> = {
  sbc: SBC_GENERIC,
  minipc: {
    ...MINIPC_GENERIC_BASE,
    id: 'mini-pc-generic',
    name: 'Mini PC',
    vendor: '',
    series: null,
    parts: MINIPC_GENERIC_BASE.parts.map((p) => ({ ...p, specs: p.id === 'cpu' ? [['Family', 'x86-64 or Arm']] : p.specs.filter(([k]) => k !== 'Input') })),
  },
  nas: { ...SYNOLOGY_SERIES, id: 'nas-generic', name: 'NAS', vendor: '', series: null },
  tower: {
    id: 'tower-generic',
    name: 'Tower server',
    vendor: '',
    series: null,
    archetype: 'tower',
    assembly: 'tower',
    parts: [
      { id: 'cpu', kind: 'cpu', label: 'Processor', specs: [] },
      { id: 'ram', kind: 'ram', label: 'Memory', count: 4, specs: [['Slots', 'Usually 4 × DIMM']] },
      { id: 'gpu', kind: 'gpu', label: 'Graphics card', specs: [['Slot', 'PCIe ×16']] },
      { id: 'bays', kind: 'storage', label: 'Drives', count: 2, specs: [['Bays', '3.5″ / 2.5″ SATA, M.2']] },
      { id: 'nic', kind: 'nic', label: 'Ethernet', specs: [] },
      psuPart(1, 'ATX'),
      fanPart(2, 'Case fans'),
    ],
  },
  rack1u: SERVER_CLASS('rack1u', '1U server'),
  rack2u: SERVER_CLASS('rack2u', '2U server'),
  rack4u: SERVER_CLASS('rack4u', '4U server'),
  switch: SWITCH_GENERIC(),
};

type Make = (m: RegExpExecArray, a: Archetype, model: string) => HardwareProfile | null;
type Rule = { test: RegExp; profile: HardwareProfile | Make };

const EXACT: Rule[] = [...SBC_EXACT, ...SERVER_EXACT, ...NETWORK_EXACT, ...NAS_EXACT, ...MINIPC_EXACT];
const SERIES: Rule[] = [...SBC_SERIES, ...SERVER_SERIES, ...NETWORK_SERIES, ...NAS_SERIES, ...MINIPC_SERIES];

/** Normalises DMI noise: (R) / (TM) / ®, repeated spaces. */
export const normaliseModel = (s: string) => (s ?? '').replace(/\((r|tm)\)|[®™]/gi, '').replace(/\s+/g, ' ').trim();

/**
 * Most specific profile for a host. A match is only used when it agrees with the host's class
 * (archetype): someone who set "tower" for a Pi in a case gets the tower model, not a bare board.
 */
export function resolveProfile(host: { model: string; archetype: Archetype }): ResolvedProfile {
  const model = normaliseModel(host.model);
  const pick = (rules: Rule[]) => {
    for (const r of rules) {
      const m = r.test.exec(model);
      if (!m) continue;
      const p = typeof r.profile === 'function' ? r.profile(m, host.archetype, model) : r.profile;
      if (p && p.archetype === host.archetype) return p;
    }
    return null;
  };
  const exact = pick(EXACT);
  if (exact) return { profile: exact, level: 'exact' };
  const series = pick(SERIES);
  if (series) return { profile: series, level: 'series' };
  return { profile: CLASS[host.archetype] ?? CLASS.minipc, level: 'class' };
}

/** Every static profile plus samples of the parsed families (for tests and the parts audit). */
export const ALL_PROFILES: HardwareProfile[] = [...SBC_PROFILES, ...MINIPC_PROFILES, ...SERVER_PROFILES, ...NETWORK_PROFILES, ...NAS_PROFILES, ...Object.values(CLASS)];
