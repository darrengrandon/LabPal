import { describe, expect, it } from 'vitest';
import { layoutScene, U } from '@/lib/layout';

describe('scene layout', () => {
  const racks = [{ id: 'r', name: 'Rack', width: '19' as const, units: 12 }];

  it('stacks rack devices by U and keeps explicit positions', () => {
    const l = layoutScene(
      [
        { id: 'srv', archetype: 'rack2u', rackId: 'r', rackU: 5 },
        { id: 'sw', archetype: 'switch', rackId: 'r', rackU: 10 },
        { id: 'auto', archetype: 'rack1u', rackId: null, rackU: null },
      ],
      racks,
    );
    const byId = Object.fromEntries(l.devices.map((d) => [d.id, d]));
    expect(byId.srv!.rackU).toBe(5);
    expect(byId.sw!.rackU).toBe(10);
    expect(byId.auto!.rackU).toBe(1);
    expect(byId.srv!.pos[1]).toBeGreaterThan(byId.auto!.pos[1]);
    expect(byId.srv!.size[1]).toBeCloseTo(2 * U - 0.03);
  });

  it('bumps overlapping devices to the next free slot', () => {
    const l = layoutScene(
      [
        { id: 'a', archetype: 'rack2u', rackId: 'r', rackU: 3 },
        { id: 'b', archetype: 'rack1u', rackId: 'r', rackU: 4 },
      ],
      racks,
    );
    const b = l.devices.find((d) => d.id === 'b')!;
    expect([3, 4]).not.toContain(b.rackU);
  });

  it('creates an implicit rack when rack devices exist without one', () => {
    const l = layoutScene([{ id: 'a', archetype: 'rack1u', rackId: null, rackU: null }], []);
    expect(l.racks).toHaveLength(1);
    expect(l.racks[0]!.implicit).toBe(true);
  });

  it('places desk devices beside the rack with fronts on z = 0', () => {
    const l = layoutScene(
      [
        { id: 'pi', archetype: 'sbc', rackId: null, rackU: null },
        { id: 'nas', archetype: 'nas', rackId: null, rackU: null },
      ],
      racks,
    );
    const rackRight = l.racks[0]!.pos[0] + l.racks[0]!.size[0] / 2;
    for (const d of l.devices) {
      expect(d.pos[0] - d.size[0] / 2).toBeGreaterThan(rackRight);
      expect(d.pos[2] + d.size[2] / 2).toBeCloseTo(0);
      expect(d.pos[1] - d.size[1] / 2).toBeCloseTo(0);
    }
    expect(l.max[0]).toBeGreaterThan(rackRight);
  });

  it('empty scene has sane bounds', () => {
    expect(layoutScene([], [])).toMatchObject({ racks: [], devices: [] });
  });
});
