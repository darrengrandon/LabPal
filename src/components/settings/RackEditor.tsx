'use client';
import type { CSSProperties } from 'react';
import { archetypeInfo, type HostView, type RackView } from '@/lib/types';
import { nudge, occupants, placementError, slotRows, unitsOf, type Occupant } from '@/lib/rack-slots';
import { IconArrowDown, IconArrowUp, IconClose } from '../icons';

type Patch = (id: string, body: Record<string, unknown>) => Promise<void>;

const range = (o: Occupant) => (o.units > 1 ? `U${o.u}–${o.u + o.units - 1}` : `U${o.u}`);

/** Gaps of consecutive empty slots, top-down, as [top, bottom]. */
function gaps(rackUnits: number, occ: Occupant[]): [number, number][] {
  const out: [number, number][] = [];
  let top: number | null = null;
  for (const r of slotRows(rackUnits, occ)) {
    if (!r.occupant && top === null) top = r.u;
    if (r.occupant && top !== null) {
      out.push([top, r.u + 1]);
      top = null;
    }
  }
  if (top !== null) out.push([top, 1]);
  return out;
}

/**
 * Slot map for one rack, top slot first: placed devices with move up/down and remove, empty
 * ranges with "Place a device". Every action is a button or select (keyboard and screen reader).
 */
export function RackSlots({ rack, racks, hosts, patch, busy }: { rack: RackView; racks: RackView[]; hosts: HostView[]; patch: Patch; busy: boolean }) {
  const inRack = hosts.filter((h) => h.rackId === rack.id && unitsOf(h.archetype) > 0);
  const occ = occupants(inRack.map((h) => ({ id: h.id, name: h.name, archetype: h.archetype, rackU: h.rackU })));
  const byId = new Map(hosts.map((h) => [h.id, h]));
  // Candidates for an empty range: every rack-mount device not placed in this rack.
  const movable = hosts.filter((h) => unitsOf(h.archetype) > 0 && !occ.some((o) => o.id === h.id));
  const unplaced = movable.filter((h) => h.rackU === null || !h.rackId);
  const rackName = (id: string | null) => racks.find((r) => r.id === id)?.name;

  type Row = { kind: 'device'; o: Occupant } | { kind: 'gap'; top: number; bottom: number };
  const rows: Row[] = [];
  const g = gaps(rack.units, occ);
  for (let u = rack.units; u >= 1; ) {
    const o = occ.find((x) => u >= x.u && u <= x.u + x.units - 1);
    if (o) {
      rows.push({ kind: 'device', o });
      u = o.u - 1;
    } else {
      const gap = g.find(([top]) => top === u)!;
      rows.push({ kind: 'gap', top: gap[0], bottom: gap[1] });
      u = gap[1] - 1;
    }
  }

  return (
    <div className="stack-sm" id={`slots-${rack.id}`}>
      <ol className="slot-map" aria-label={`${rack.name} slots, top to bottom`}>
        {rows.map((r) => {
          if (r.kind === 'device') {
            const h = byId.get(r.o.id)!;
            const up = nudge(rack.units, occ, r.o, 1);
            const down = nudge(rack.units, occ, r.o, -1);
            return (
              <li key={r.o.id} className="slot-row" data-kind="device" style={{ '--span': r.o.units } as CSSProperties}>
                <span className="slot-u num">{range(r.o)}</span>
                <span className="stack-sm gap-0 min-0 grow">
                  <span className="truncate w-medium">{h.name}</span>
                  <span className="xsmall muted">{archetypeInfo(h.archetype).label}</span>
                </span>
                <span className="slot-actions">
                  <button type="button" className="btn btn-ghost btn-icon" aria-label={`Move ${h.name} up`} disabled={busy || up === null} onClick={() => up !== null && patch(h.id, { rackId: rack.id, rackU: up })}>
                    <IconArrowUp />
                  </button>
                  <button type="button" className="btn btn-ghost btn-icon" aria-label={`Move ${h.name} down`} disabled={busy || down === null} onClick={() => down !== null && patch(h.id, { rackId: rack.id, rackU: down })}>
                    <IconArrowDown />
                  </button>
                  <button type="button" className="btn btn-ghost btn-icon" aria-label={`Take ${h.name} out of ${rack.name}`} disabled={busy} onClick={() => patch(h.id, { rackId: null })}>
                    <IconClose />
                  </button>
                </span>
              </li>
            );
          }
          const size = r.top - r.bottom + 1;
          const fits = movable.filter((h) => !placementError(rack.units, occ, r.bottom, unitsOf(h.archetype)) && unitsOf(h.archetype) <= size);
          const label = size > 1 ? `U${r.bottom}–${r.top}` : `U${r.bottom}`;
          const selectId = `place-${rack.id}-${r.bottom}`;
          return (
            <li key={`gap-${r.bottom}`} className="slot-row" data-kind="gap">
              <span className="slot-u num">{label}</span>
              <span className="grow xsmall muted">Empty, {size}U</span>
              {fits.length ? (
                <>
                  <label htmlFor={selectId} className="sr-only">
                    Place a device at {label}
                  </label>
                  <select
                    id={selectId}
                    className="select w-auto"
                    value=""
                    disabled={busy}
                    onChange={(e) => e.target.value && patch(e.target.value, { rackId: rack.id, rackU: r.bottom })}
                  >
                    <option value="">Place a device</option>
                    {fits.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name} ({unitsOf(h.archetype)}U{h.rackId && h.rackId !== rack.id && h.rackU !== null ? `, now in ${rackName(h.rackId) ?? 'another rack'}` : ''})
                      </option>
                    ))}
                  </select>
                </>
              ) : null}
            </li>
          );
        })}
      </ol>
      {unplaced.length ? (
        <p className="xsmall muted">
          Not placed: {unplaced.map((h) => `${h.name} (${unitsOf(h.archetype)}U${h.rackId === rack.id ? ', automatic' : ''})`).join(', ')}. Devices without a slot are drawn in the first free space.
        </p>
      ) : null}
    </div>
  );
}
