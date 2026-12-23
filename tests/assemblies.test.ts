import { describe, expect, it } from 'vitest';
import { ALL_PROFILES } from '@/lib/hardware/registry';
import { buildAssembly, genericAssembly } from '@/lib/hardware/assemblies';
import { box, cyl, modelBounds, partBounds, shapeBounds } from '@/lib/hardware/shapes';

describe('shape bounds', () => {
  it('boxes are centred on p', () => {
    expect(shapeBounds(box([10, 2, -4], [4, 2, 8], 'pcb'))).toEqual({ min: [8, 1, -8], max: [12, 3, 0] });
  });
  it('cylinders extend along their axis', () => {
    expect(shapeBounds(cyl([0, 0, 0], 2, 10, 'metal'))).toEqual({ min: [-2, -5, -2], max: [2, 5, 2] });
    expect(shapeBounds(cyl([0, 0, 0], 2, 10, 'metal', 'x'))).toEqual({ min: [-5, -2, -2], max: [5, 2, 2] });
    expect(shapeBounds(cyl([1, 0, 0], 2, 10, 'metal', 'z'))).toEqual({ min: [-1, -2, -5], max: [3, 2, 5] });
  });
  it('part bounds merge every entry of the same part', () => {
    const b = partBounds({ parts: [{ id: 'usb', shapes: [box([0, 0, 0], [2, 2, 2], 'metal')] }, { id: 'usb', shapes: [box([10, 0, 0], [2, 2, 2], 'metal')] }, { id: null, shapes: [box([0, 0, 0], [100, 1, 100], 'pcb')] }], leds: [] });
    expect(b.get('usb')).toEqual({ min: [-1, -1, -1], max: [11, 1, 1] });
    expect(b.size).toBe(1);
  });
});

describe('assemblies', () => {
  for (const profile of ALL_PROFILES)
    it(`${profile.id}: draws every part and only known parts`, () => {
      const model = buildAssembly(profile);
      const known = new Set(profile.parts.map((p) => p.id));
      const drawn = new Set(model.parts.filter((p) => p.id && p.shapes.length).map((p) => p.id!));
      for (const id of known) expect(drawn.has(id), `${profile.id} draws ${id}`).toBe(true);
      for (const id of drawn) expect(known.has(id), `${profile.id}: ${id} is a profile part`).toBe(true);
      for (const l of model.leds) expect(known.has(l.part), `${profile.id} led ${l.part}`).toBe(true);
      const b = modelBounds(model);
      for (let i = 0; i < 3; i++) expect(b.max[i]! - b.min[i]!, `${profile.id} extent ${i}`).toBeGreaterThan(0);
      // Everything sits on or above the floor plane.
      expect(b.min[1]).toBeGreaterThanOrEqual(0);
    });

  it('the generic layout gives each part its own cell', () => {
    const m = genericAssembly(ALL_PROFILES[0]!.parts);
    const pb = [...partBounds(m).values()];
    for (let i = 0; i < pb.length; i++)
      for (let j = i + 1; j < pb.length; j++) {
        const a = pb[i]!;
        const b = pb[j]!;
        const overlap = a.min[0] < b.max[0] && b.min[0] < a.max[0] && a.min[2] < b.max[2] && b.min[2] < a.max[2];
        expect(overlap).toBe(false);
      }
  });
});

describe('assembly layout', () => {
  // Shapes of different parts must not interpenetrate (touching faces and thin overlays are fine).
  const overlap = (a: ReturnType<typeof shapeBounds>, b: ReturnType<typeof shapeBounds>) => {
    let v = 1;
    for (let i = 0; i < 3; i++) v *= Math.max(0, Math.min(a.max[i]!, b.max[i]!) - Math.max(a.min[i]!, b.min[i]!));
    return v;
  };
  const seen = new Set<string>();
  for (const profile of ALL_PROFILES) {
    const key = `${profile.assembly}:${profile.archetype}:${profile.parts.map((p) => p.id).join(',')}`;
    if (seen.has(key)) continue;
    seen.add(key);
    it(`${profile.id}: parts do not collide`, () => {
      const model = buildAssembly(profile);
      const shapes = model.parts.filter((p) => p.id).flatMap((p) => p.shapes.filter((s) => s.t !== 'text').map((s) => ({ id: p.id!, b: shapeBounds(s) })));
      const hits: string[] = [];
      for (let i = 0; i < shapes.length; i++)
        for (let j = i + 1; j < shapes.length; j++) {
          const a = shapes[i]!;
          const c = shapes[j]!;
          if (a.id === c.id) continue;
          const v = overlap(a.b, c.b);
          if (v > 2) hits.push(`${a.id} × ${c.id}: ${v.toFixed(0)} mm³`);
        }
      expect([...new Set(hits)]).toEqual([]);
    });
  }
});
