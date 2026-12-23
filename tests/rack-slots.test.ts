import { describe, expect, it } from 'vitest';
import { firstFree, minRackUnits, nudge, occupants, placementError, slotRows } from '@/lib/rack-slots';

const occ = [
  { id: 'srv', u: 5, units: 2 }, // 5–6
  { id: 'sw', u: 10, units: 1 },
];

describe('placementError', () => {
  it('accepts free slots and the device own current slot', () => {
    expect(placementError(12, occ, 1, 4)).toBeNull();
    expect(placementError(12, occ, 7, 2)).toBeNull();
    expect(placementError(12, occ, 6, 1, 'srv')).toBeNull();
  });
  it('rejects overlaps, out-of-rack slots and non-rack devices', () => {
    expect(placementError(12, occ, 4, 2)).toMatch(/overlap a device at 5–6/);
    expect(placementError(12, occ, 6, 1)).toMatch(/overlap/);
    expect(placementError(12, occ, 10, 1)).toMatch(/overlap a device at 10$/);
    expect(placementError(12, occ, 12, 2)).toMatch(/needs slots up to 13; this rack has 12/);
    expect(placementError(12, occ, 13, 1)).toMatch(/outside this 12U rack/);
    expect(placementError(12, occ, 0, 1)).toMatch(/1 or higher/);
    expect(placementError(12, occ, 2.5, 1)).toMatch(/1 or higher/);
    expect(placementError(12, occ, 1, 0)).toMatch(/rack-mount/);
  });
});

describe('nudge', () => {
  it('moves by one when free and jumps over neighbours to reorder', () => {
    expect(nudge(12, occ, { id: 'sw', u: 10, units: 1 }, 1)).toBe(11);
    expect(nudge(12, occ, { id: 'sw', u: 10, units: 1 }, -1)).toBe(9);
    // 1U at 7 moving down skips the 2U at 5–6 and lands on 4.
    expect(nudge(12, [...occ, { id: 'x', u: 7, units: 1 }], { id: 'x', u: 7, units: 1 }, -1)).toBe(4);
  });
  it('returns null at the rack edges or when blocked to the edge', () => {
    expect(nudge(12, occ, { id: 'top', u: 12, units: 1 }, 1)).toBeNull();
    expect(nudge(12, [{ id: 'a', u: 1, units: 1 }], { id: 'a', u: 1, units: 1 }, -1)).toBeNull();
    expect(nudge(6, [{ id: 'b', u: 1, units: 4 }, { id: 'a', u: 5, units: 2 }], { id: 'a', u: 5, units: 2 }, -1)).toBeNull();
  });
});

describe('slot helpers', () => {
  it('finds the lowest free slot for a size', () => {
    expect(firstFree(12, occ, 4)).toBe(1);
    expect(firstFree(12, [{ id: 'a', u: 1, units: 4 }], 2)).toBe(5);
    expect(firstFree(4, [{ id: 'a', u: 1, units: 4 }], 1)).toBeNull();
  });
  it('lists rows top-down with multi-U devices spanning rows', () => {
    const rows = slotRows(6, [{ id: 'a', u: 2, units: 2 }]);
    expect(rows.map((r) => r.u)).toEqual([6, 5, 4, 3, 2, 1]);
    expect(rows.filter((r) => r.occupant?.id === 'a').map((r) => [r.u, r.top])).toEqual([
      [3, true],
      [2, false],
    ]);
  });
  it('knows how far a rack can shrink', () => {
    expect(minRackUnits(occ)).toBe(10);
    expect(minRackUnits([])).toBe(0);
  });
  it('builds occupants only from placed rack devices', () => {
    expect(
      occupants([
        { id: 'a', name: 'a', archetype: 'rack2u', rackU: 3 },
        { id: 'b', name: 'b', archetype: 'rack1u', rackU: null },
        { id: 'c', name: 'c', archetype: 'nas', rackU: 1 },
      ]),
    ).toEqual([{ id: 'a', u: 3, units: 2 }]);
  });
});
