import type { HardwareProfile, PartDef, PartKind } from './registry';
import { Builder, box, type AssemblyModel, type Mat } from './shapes';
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
};

export function genericAssembly(parts: PartDef[]): AssemblyModel {
  const b = new Builder();
  const cols = Math.ceil(Math.sqrt(parts.length));
  const rows = Math.ceil(parts.length / cols);
  const cell = 60;
  const W = cols * cell + 20;
  const D = rows * cell + 20;
  b.part(null, box([0, 2, 0], [W, 4, D], 'chassis'));
  parts.forEach((p, i) => {
    const x = -W / 2 + 10 + cell * (i % cols) + cell / 2;
    const z = -D / 2 + 10 + cell * Math.floor(i / cols) + cell / 2;
    const h = p.kind === 'cpu' ? 14 : p.kind === 'cooling' ? 24 : 10;
    b.part(p.id, box([x, 4 + h / 2, z], [cell - 14, h, cell - 14], KIND_MAT[p.kind]));
  });
  return b.build();
}

type Build = (profile: HardwareProfile) => AssemblyModel;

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

const cache = new Map<string, AssemblyModel>();

/** Assemblies are deterministic per profile: built once, then shared (stable identity for React). */
export function buildAssembly(profile: HardwareProfile): AssemblyModel {
  const hit = cache.get(profile.id);
  if (hit) return hit;
  const build = BUILDERS[profile.assembly];
  const model = build ? build(profile) : genericAssembly(profile.parts);
  cache.set(profile.id, model);
  return model;
}
