import { archetypeInfo } from './types';

/** Pure rack slot logic shared by the API (validation) and the Settings rack editor. */

export type SlotDevice = { id: string; name: string; archetype: string; rackU: number | null };
export type Occupant = { id: string; u: number; units: number };

export const unitsOf = (archetype: string) => {
  const a = archetypeInfo(archetype);
  return a.rack ? a.units : 0;
};

/** Devices with an explicit slot in this rack, as occupied ranges. */
export function occupants(devices: SlotDevice[]): Occupant[] {
  return devices.filter((d) => d.rackU !== null && unitsOf(d.archetype) > 0).map((d) => ({ id: d.id, u: d.rackU!, units: unitsOf(d.archetype) }));
}

/** Why a device of `units` cannot start at slot `u` (counted from 1 at the bottom), or null if it can. */
export function placementError(rackUnits: number, others: Occupant[], u: number, units: number, selfId?: string): string | null {
  if (units <= 0) return 'Only rack-mount devices go in a rack';
  if (!Number.isInteger(u) || u < 1) return 'Slot must be 1 or higher';
  if (u + units - 1 > rackUnits) return units === 1 ? `Slot ${u} is outside this ${rackUnits}U rack` : `A ${units}U device at slot ${u} needs slots up to ${u + units - 1}; this rack has ${rackUnits}`;
  for (const o of others) {
    if (o.id === selfId) continue;
    if (u <= o.u + o.units - 1 && o.u <= u + units - 1) return `Slots ${u}–${u + units - 1} overlap a device at ${o.u}${o.units > 1 ? `–${o.u + o.units - 1}` : ''}`;
  }
  return null;
}

/**
 * Next slot in direction `delta` (+1 up, -1 down) where the device fits, jumping over others,
 * so "move up" past a neighbour reorders them. Null when nothing fits that way.
 */
export function nudge(rackUnits: number, others: Occupant[], self: Occupant, delta: 1 | -1): number | null {
  for (let u = self.u + delta; u >= 1 && u + self.units - 1 <= rackUnits; u += delta) {
    if (!placementError(rackUnits, others, u, self.units, self.id)) return u;
  }
  return null;
}

/** Lowest free slot for a device of `units`, or null if the rack is full. */
export function firstFree(rackUnits: number, others: Occupant[], units: number): number | null {
  for (let u = 1; u + units - 1 <= rackUnits; u++) if (!placementError(rackUnits, others, u, units)) return u;
  return null;
}

export type SlotRow = { u: number; occupant: Occupant | null; top: boolean };

/** Rows from the top slot down; a multi-U device appears on each of its slots, `top` marks its first row. */
export function slotRows(rackUnits: number, occ: Occupant[]): SlotRow[] {
  const rows: SlotRow[] = [];
  for (let u = rackUnits; u >= 1; u--) {
    const o = occ.find((x) => u >= x.u && u <= x.u + x.units - 1) ?? null;
    rows.push({ u, occupant: o, top: !!o && u === o.u + o.units - 1 });
  }
  return rows;
}

/** Smallest height the rack can shrink to without cutting off a placed device. */
export function minRackUnits(occ: Occupant[]): number {
  return occ.reduce((m, o) => Math.max(m, o.u + o.units - 1), 0);
}
