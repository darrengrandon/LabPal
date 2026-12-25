import type { Assembly, HardwareProfile, PartDef, PartKind } from './registry';
import { brandingFor, brandingKey, type BrandInput, type Branding, type ChassisKind } from './branding';
import { Builder, box, cyl, lettering, rbox, type AssemblyModel, type Mat } from './shapes';
import { rpi5Assembly } from './rpi5';
import { serverAssembly } from './server';
import { boardAssembly, miniPcAssembly, nasAssembly, switchAssembly, towerAssembly } from './devices';

/**
 * Procedural assemblies per profile. Each dedicated builder draws every part of its profile;
 * `genericAssembly` is the fallback: a matte tray with one labelled block per part, laid out on
 * a grid, so any profile is inspectable before it has a dedicated model.
 */

const KIND_MAT: Record<PartKind, Mat> = {
  cpu: 'metal',
  ram: 'package',
  storage: 'plastic',
  nic: 'metalDark',
  power: 'plastic',
  cooling: 'fan',
  expansion: 'plasticLight',
  gpu: 'chassis',
  management: 'package',
  mechanical: 'metalDark',
  external: 'plasticLight',
};

export function genericAssembly(parts: PartDef[]): AssemblyModel {
  const b = new Builder();
  const cols = Math.ceil(Math.sqrt(Math.max(1, parts.length)));
  const rows = Math.ceil(Math.max(1, parts.length) / cols);
  const cell = 60;
  const W = cols * cell + 28;
  const D = rows * cell + 28;
  // Beveled chassis tray on standoffs, matte black PCB substrate, corner mounting pads.
  b.part(null, [
    rbox([0, 2, 0], [W, 4, D], 'chassis', 2),
    box([0, 5.2, 0], [W - 10, 1.6, D - 10], 'board'),
    ...[-1, 1].flatMap((sx) =>
      [-1, 1].map((sz) => cyl([sx * (W / 2 - 12), 6.08, sz * (D / 2 - 12)], 3.2, 0.16, 'gold')),
    ),
    ...[-1, 1].flatMap((sx) =>
      [-1, 1].map((sz) => cyl([sx * (W / 2 - 12), 6.12, sz * (D / 2 - 12)], 1.6, 0.2, 'slot')),
    ),
  ]);
  parts.forEach((p, i) => {
    const x = -W / 2 + 14 + cell * (i % cols) + cell / 2;
    const z = -D / 2 + 14 + cell * Math.floor(i / cols) + cell / 2;
    const h = p.kind === 'cpu' ? 14 : p.kind === 'cooling' ? 24 : 10;
    const m = KIND_MAT[p.kind];
    const w = cell - 14;
    b.part(p.id, [
      rbox([x, 6 + h / 2, z], [w, h, w], m, 1.2),
      lettering([x, 6 + h + 0.05, z], w * 0.78, w * 0.34, p.label.slice(0, 14), 4.2, {
        font: 'mono',
        m: m === 'metal' || m === 'plasticLight' || m === 'chassis' ? 'plastic' : 'silk',
      }),
    ]);
  });
  const first = parts[0];
  if (first) b.led([-W / 2 + 12, 6.6, D / 2 - 8], first.id, 'power');
  return b.build();
}

type Build = (profile: HardwareProfile, brand: Branding) => AssemblyModel;

/** Dedicated builders by assembly kind; anything missing uses the generic layout. */
const BUILDERS: Partial<Record<HardwareProfile['assembly'], Build>> = {
  rpi5: rpi5Assembly,
  rpi4: boardAssembly,
  board: boardAssembly,
  server: serverAssembly,
  switch: switchAssembly,
  minipc: miniPcAssembly,
  nas: nasAssembly,
  tower: towerAssembly,
};

const CHASSIS: Record<Assembly, ChassisKind> = { rpi5: 'sbc', rpi4: 'sbc', board: 'sbc', server: 'server', switch: 'switch', minipc: 'minipc', nas: 'nas', tower: 'tower' };

const cache = new Map<string, AssemblyModel>();

/** The branding a host's report gives this profile (see `branding.ts`). */
export const hostBranding = (profile: HardwareProfile, hw?: BrandInput) => brandingFor(CHASSIS[profile.assembly], hw);

function bayTag(profile: HardwareProfile) {
  return profile.layout && 'bayForm' in profile.layout && profile.layout.bayForm ? `|bay:${profile.layout.bayForm}` : '';
}

/** Cache key of the assembly for this profile and report: equal keys, identical models. */
export const assemblyKey = (profile: HardwareProfile, hw?: BrandInput) => `${profile.id}${bayTag(profile)}|${brandingKey(hostBranding(profile, hw))}`;

/**
 * Assemblies are deterministic per profile and reported hardware: built once, then shared
 * (stable identity for React across polls).
 */
export function buildAssembly(profile: HardwareProfile, hw?: BrandInput): AssemblyModel {
  const brand = hostBranding(profile, hw);
  const key = `${profile.id}${bayTag(profile)}|${brandingKey(brand)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  if (cache.size >= 256) cache.clear();
  const build = BUILDERS[profile.assembly];
  const model = build ? build(profile, brand) : genericAssembly(profile.parts);
  cache.set(key, model);
  return model;
}
