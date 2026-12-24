import { describe, expect, it } from 'vitest';
import { resolveProfile } from '@/lib/hardware/registry';
import { buildAssembly } from '@/lib/hardware/assemblies';
import { fittedAssembly } from '@/lib/hardware/drives';
import { boundsOf, modelBounds } from '@/lib/hardware/shapes';
import { demoStorage } from '@/server/demo/storage';
import { DEMO_HOSTS } from '@/server/demo/seed';

const demo = (id: string) => DEMO_HOSTS.find((h) => h.id === id)!;

describe('X-Ray shell', () => {
  it.each(['forge', 'atlas', 'tiny-01', 'vault'])('%s has a closed-case shell inside its outline, kept through drive fitting', (id) => {
    const h = demo(id);
    const { profile } = resolveProfile(h);
    const base = buildAssembly(profile, h.hw);
    expect(base.shell?.length, 'shell panels').toBeGreaterThan(0);
    // The shell closes the case: it lies within the model's footprint (± a panel thickness).
    const m = modelBounds(base);
    const s = boundsOf(base.shell!);
    for (let i = 0; i < 3; i++) {
      expect(s.min[i]!).toBeGreaterThanOrEqual(m.min[i]! - 3);
      expect(s.max[i]!).toBeLessThanOrEqual(m.max[i]! + 3);
    }
    // Shell panels are case material and never pickable parts.
    for (const p of base.shell!) expect(['chassis', 'chassisLight']).toContain(p.m);
    const storage = demoStorage(h.id, h.disks, () => 0.5);
    const fitted = fittedAssembly(`xray-${id}`, base, storage)?.model ?? base;
    expect(fitted.shell).toEqual(base.shell);
  });

  it('open boards have no shell (nothing to see through)', () => {
    const h = demo('pi-witness');
    expect(buildAssembly(resolveProfile(h).profile, h.hw).shell).toBeUndefined();
  });
});
