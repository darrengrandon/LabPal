import { describe, expect, it } from 'vitest';
import { detailFor, frontBadgeText } from '@/components/rack/geometry';

const ALL = ['sbc', 'minipc', 'nas', 'tower', 'rack1u', 'rack2u', 'rack4u', 'switch', 'unknown-custom'] as const;

describe('rack chassis detailFor', () => {
  it('generates beveled, recessed, grounded detail for every archetype plus fallback', () => {
    const sizes: Record<(typeof ALL)[number], [number, number, number]> = {
      sbc: [0.94, 0.32, 0.66],
      minipc: [1.82, 0.36, 1.78],
      nas: [1.66, 2.24, 2.3],
      tower: [2.0, 4.4, 4.5],
      rack1u: [4.4, 0.4145, 6.56],
      rack2u: [4.4, 0.859, 6.56],
      rack4u: [4.4, 1.748, 6.56],
      switch: [4.4, 0.4145, 6.56],
      'unknown-custom': [1.8, 0.45, 1.6],
    };

    for (const arch of ALL) {
      const sz = sizes[arch];
      const d = detailFor(arch, sz, false, 8);
      expect(d.bevelRadius, arch).toBeGreaterThan(0.01);
      expect(d.collars.length, `${arch} collars`).toBeGreaterThan(0);
      expect(d.slots.length, `${arch} slots`).toBeGreaterThan(0);
      expect(d.seams.length, `${arch} seams`).toBeGreaterThan(0);
      expect(d.vents.length, `${arch} vents`).toBeGreaterThan(0);
      if (arch !== 'sbc') {
        expect(d.ventBacks.length, `${arch} ventBacks`).toBeGreaterThan(0);
      }

      const isRack = arch.startsWith('rack') || arch === 'switch';
      if (isRack) {
        expect(d.ears.length, `${arch} ears`).toBe(2);
        expect(d.feet.length, `${arch} feet`).toBe(0);
      } else {
        expect(d.feet.length, `${arch} feet`).toBe(4);
      }
      if (arch === 'nas' || arch.startsWith('rack')) {
        expect(d.sleds.length, `${arch} sleds`).toBeGreaterThan(0);
        expect(d.latches.length, `${arch} latches`).toBe(d.sleds.length);
      }
      // Every foot rests inside the bottom face (-H/2).
      for (const f of d.feet) {
        expect(f.p[1] - f.h / 2).toBeCloseTo(-sz[1] / 2, 4);
      }
    }
  });
});

describe('frontBadgeText', () => {
  it('derives concise universal silkscreen badges from any detected model string', () => {
    expect(frontBadgeText('Dell OptiPlex 7080 Micro', 'tiny-01')).toBe('OptiPlex 7080');
    expect(frontBadgeText('Raspberry Pi 5 Model B Rev 1.0', 'pi-witness')).toBe('Raspberry Pi 5');
    expect(frontBadgeText('Synology DS923+ (4-bay)', 'vault')).toBe('DS923+');
    expect(frontBadgeText('Dell PowerEdge R740', 'atlas')).toBe('PowerEdge R740');
    expect(frontBadgeText('UniFi USW-24-PoE', 'core-sw')).toBe('UniFi USW-24-PoE');
    expect(frontBadgeText('', 'my-homelab-box')).toBe('my-homelab-box');
    expect(frontBadgeText('Supermicro SuperServer SYS-5019D-FN8TP', 'fw').length).toBeLessThanOrEqual(16);
  });
});
