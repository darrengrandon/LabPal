import 'server-only';
import { and, eq, ne } from 'drizzle-orm';
import type { DB } from '../db';
import { hosts, racks, type Host } from '../db/schema';
import { HttpError } from '../api';
import { firstFree, minRackUnits, occupants, placementError, unitsOf } from '@/lib/rack-slots';

type Patch = { archetype?: string; rackId?: string | null; rackU?: number | null };

/**
 * Final rack placement for a host update, validated against the rack's height and the other
 * devices placed in it. Moving to another rack without a slot keeps the slot if it fits there,
 * else takes the lowest free one. A device switched to a desk model keeps its stored slot (it is
 * simply not drawn in the rack), so switching back restores it.
 */
export function resolvePlacement(db: DB, h: Host, p: Patch): { rackId: string | null; rackU: number | null } {
  const archetype = p.archetype ?? h.archetype;
  const rackId = p.rackId !== undefined ? p.rackId : h.rackId;
  let rackU = p.rackU !== undefined ? p.rackU : h.rackU;
  const units = unitsOf(archetype);
  if (!rackId) {
    if (p.rackU != null) throw new HttpError(400, 'Choose a rack before a slot', { rackU: 'Choose a rack first' });
    return { rackId: null, rackU: p.rackId === null ? null : rackU };
  }
  const rack = db.select().from(racks).where(eq(racks.id, rackId)).get();
  if (!rack) throw new HttpError(400, 'Rack not found');
  if (units === 0) {
    if (p.rackId !== undefined || p.rackU !== undefined) throw new HttpError(400, 'Only rack-mount devices go in a rack');
    return { rackId, rackU };
  }
  const others = occupants(db.select().from(hosts).where(and(eq(hosts.rackId, rackId), ne(hosts.id, h.id))).all());
  if (rackU === null || (p.rackU === undefined && placementError(rack.units, others, rackU, units))) {
    if (p.rackU === null) return { rackId, rackU: null };
    rackU = firstFree(rack.units, others, units);
    if (rackU === null) throw new HttpError(409, `${rack.name} has no free ${units}U slot`);
    return { rackId, rackU };
  }
  const err = placementError(rack.units, others, rackU, units);
  if (err) throw new HttpError(409, err, { rackU: err });
  return { rackId, rackU };
}

/** Refuses shrinking a rack below its highest placed device. */
export function checkRackResize(db: DB, rackId: string, units: number) {
  const placed = db.select().from(hosts).where(eq(hosts.rackId, rackId)).all();
  const need = minRackUnits(occupants(placed));
  if (units < need) throw new HttpError(409, `A device sits at slot ${need}; move it before shrinking the rack to ${units}U`, { units: `At least ${need}U` });
}
