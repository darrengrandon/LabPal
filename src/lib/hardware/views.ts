import type { HostView } from '../types';
import { boundsOf, partBounds, type AssemblyModel, type Bounds, type V3 } from './shapes';
import type { PartKind } from './profile';

/**
 * Inspector view modes. Pure: an assembly and the host's latest report in, per-part offsets and
 * temperature readings out.
 *
 * Exploded view lifts the layers a person would take off first: the cooler over the processor,
 * graphics and expansion cards out of their slots, drives out of their bays, add-on boards off
 * their headers. Everything else stays where it is, so the board reads as the reference.
 *
 * Thermal view tints the parts that reported a temperature (processor, drives, chips the kernel
 * exposes through hwmon) on a matte ramp, and lists the readings so colour is never the only cue.
 */

export type PartInfo = { id: string; kind: PartKind | string; label: string };

const center = (b: Bounds): V3 => [0, 1, 2].map((i) => (b.min[i]! + b.max[i]!) / 2) as V3;
const overlaps = (a: Bounds, b: Bounds, k: number) => Math.min(a.max[k]!, b.max[k]!) - Math.max(a.min[k]!, b.min[k]!) > 0;

/** The outward axis from `from` to `to`, never downwards (nothing sinks through the floor). */
function outward(from: V3, to: V3): V3 {
  const d = [to[0] - from[0], Math.max(0, to[1] - from[1]), to[2] - from[2]];
  const k = d.map(Math.abs).indexOf(Math.max(...d.map(Math.abs)));
  const out: V3 = [0, 0, 0];
  out[k] = Math.sign(d[k]!) || 1;
  return out;
}

export function explodeOffsets(model: AssemblyModel, parts: PartInfo[]): Record<string, V3> {
  const pb = partBounds(model);
  if (!pb.size) return {};
  const all = boundsOf(model.parts.flatMap((p) => p.shapes.filter((s) => s.t !== 'text')));
  const size = [0, 1, 2].map((i) => all.max[i]! - all.min[i]!);
  const R = Math.max(...size);
  const mid = center(all);
  const kind = new Map(parts.map((p) => [p.id, p.kind]));
  const cpus = [...pb].filter(([id]) => kind.get(id) === 'cpu').map(([, b]) => b);
  const out: Record<string, V3> = {};
  const push = (id: string, dir: V3, dist: number) => {
    out[id] = dir.map((v) => v * dist) as V3;
  };
  for (const [id, b] of pb) {
    const k = kind.get(id) ?? (id.startsWith('drive:') ? 'storage' : id.startsWith('card:') ? 'expansion' : undefined);
    const c = center(b);
    if (id.startsWith('drive:')) {
      // Drives in front bays slide out of the front; internal drives (M.2, a mini PC's 2.5″) lift.
      const front = pb.has('bays') && b.max[2]! > all.max[2]! - size[2]! * 0.2;
      push(id, front ? [0, 0, 1] : [0, 1, 0], R * (front ? 0.28 : 0.18));
      continue;
    }
    if (k === 'gpu' || id === 'gpu' || id.startsWith('card:') || id === 'hat') {
      // Cards in a flat chassis (server risers) or high up lift straight up; others leave their slot outwards.
      const flat = size[1]! < 0.35 * Math.min(size[0]!, size[2]!);
      const top = flat || b.min[1]! > mid[1]!;
      push(id, top ? [0, 1, 0] : outward(mid, c), R * 0.3);
      continue;
    }
    if (k === 'cooling') {
      // Only the cooler sitting on a processor: case fans and fan headers stay.
      // Over it in plan (a blower or fan on a mini PC, an SBC cooler) lifts up; beside it on a
      // vertical board (a tower's cooler) moves out from the board.
      const above = cpus.find((cb) => overlaps(cb, b, 0) && overlaps(cb, b, 2) && b.max[1]! > cb.min[1]!);
      const beside = cpus.find((cb) => [0, 1, 2].filter((i) => overlaps(cb, b, i)).length >= 2);
      if (above) push(id, [0, 1, 0], R * 0.22);
      else if (beside) push(id, outward(center(beside), c), R * 0.26);
    }
  }
  return out;
}

const cache = new WeakMap<AssemblyModel, Record<string, V3>>();
/**
 * `explodeOffsets`, kept per assembly: assemblies are cached per profile and reported hardware,
 * and part kinds follow from the profile, so the offsets keep their identity across polls.
 */
export function cachedExplode(model: AssemblyModel, parts: PartInfo[]) {
  const hit = cache.get(model);
  if (hit) return hit;
  const o = explodeOffsets(model, parts);
  cache.set(model, o);
  return o;
}

/** Bounds moved by an offset (selection outline of an exploded part). */
export const shifted = (b: Bounds, o: V3 | undefined): Bounds => (o ? { min: b.min.map((v, i) => v + o[i]!) as V3, max: b.max.map((v, i) => v + o[i]!) as V3 } : b);

export type ThermalReading = { part: string; label: string; c: number; source: string };

/** Kernel hwmon chip names → the part they describe. */
const CHIP_RULES: { re: RegExp; match: (p: PartInfo) => boolean }[] = [
  { re: /^(amdgpu|nouveau|radeon|nvidia)/i, match: (p) => p.kind === 'gpu' },
  { re: /^(mlx[45]|ixgbe|i40e|ice|bnxt|cxgb)/i, match: (p) => p.id.startsWith('card:') && p.kind === 'nic' },
  { re: /^(mpt3sas|megaraid)/i, match: (p) => p.id.startsWith('card:') && p.kind === 'storage' },
  { re: /^(pch_|chipset)/i, match: (p) => p.id === 'chipset' || p.id === 'pch' },
  { re: /^rp1/i, match: (p) => p.id === 'rp1' },
  { re: /^(r8169|igc|e1000e|atlantic)/i, match: (p) => p.kind === 'nic' && !p.id.startsWith('card:') && p.id !== 'wifi' },
];

export function thermalReadings(parts: PartInfo[], host: HostView): ThermalReading[] {
  const t = host.telemetry;
  if (!t) return [];
  const out: ThermalReading[] = [];
  const seen = new Set<string>();
  const add = (p: PartInfo, c: number, source: string) => {
    if (seen.has(p.id) || !Number.isFinite(c)) return;
    seen.add(p.id);
    out.push({ part: p.id, label: p.label, c, source });
  };
  if (t.temp !== null) for (const p of parts) if (p.kind === 'cpu') add(p, t.temp, 'CPU sensor');
  for (const d of t.storage?.drives ?? []) {
    const p = parts.find((x) => x.id === `drive:${d.name}`);
    if (p && d.temp !== null) add(p, d.temp, d.kind === 'nvme' ? 'NVMe sensor' : 'S.M.A.R.T.');
  }
  for (const s of t.hw?.temps ?? []) {
    const rule = CHIP_RULES.find((r) => r.re.test(s.chip));
    const p = rule ? parts.find((x) => !seen.has(x.id) && rule.match(x)) : undefined;
    if (p) add(p, s.c, s.label || s.chip);
  }
  return out;
}

/** Matte heat ramp: 0 at 30 °C, 1 at 90 °C. */
export const heatAmount = (c: number) => Math.max(0, Math.min(1, (c - 30) / 60));

export function thermalTints(readings: ThermalReading[]): Record<string, number> {
  return Object.fromEntries(readings.map((r) => [r.part, 0.25 + heatAmount(r.c) * 0.65]));
}

/** Plain-language band for the readings list (status as text, not colour). */
export const heatBand = (c: number) => (c >= 85 ? 'Hot' : c >= 70 ? 'Warm' : c >= 45 ? 'Normal' : 'Cool');
