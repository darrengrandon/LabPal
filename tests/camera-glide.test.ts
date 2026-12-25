import { describe, expect, it } from 'vitest';
import { createGlide, cubicEaseOut, MAX_GLIDE_DT, stepGlide } from '@/lib/camera-glide';

describe('camera-glide', () => {
  it('cubicEaseOut is monotonic from 0 to 1 and clamps out-of-range inputs', () => {
    expect(cubicEaseOut(-0.5)).toBe(0);
    expect(cubicEaseOut(0)).toBe(0);
    expect(cubicEaseOut(1)).toBe(1);
    expect(cubicEaseOut(2)).toBe(1);
    const samples = [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1].map(cubicEaseOut);
    for (let i = 1; i < samples.length; i++) {
      expect(samples[i]!).toBeGreaterThanOrEqual(samples[i - 1]!);
    }
    // Ease-out starts faster than linear and decelerates.
    expect(cubicEaseOut(0.5)).toBeGreaterThan(0.5);
  });

  it('clamps large frame deltas so spikes or tab resumes never jump to the end', () => {
    const g = createGlide([0, 0, 10], [10, 0, 0], [0, 0, 0], [2, 0, 0], 0.5);
    const r = stepGlide(g, 5.0, false);
    expect(g.elapsed).toBeCloseTo(MAX_GLIDE_DT, 6);
    expect(r.done).toBe(false);
    expect(r.pos[0]).toBeGreaterThan(0);
    expect(r.pos[0]).toBeLessThan(10);
  });

  it('snaps immediately when reduced motion is enabled', () => {
    const g = createGlide([1, 2, 3], [9, 8, 7], [0, 0, 0], [4, 5, 6], 0.5);
    const r = stepGlide(g, 0.016, true);
    expect(r).toEqual({ pos: [9, 8, 7], target: [4, 5, 6], done: true });
  });

  it('converges exactly to the target endpoint at elapsed >= duration', () => {
    const g = createGlide([0, 0, 0], [10, 20, 30], [0, 0, 0], [1, 2, 3], 0.2);
    let last = stepGlide(g, 0.04, false);
    for (let i = 0; i < 6 && !last.done; i++) {
      last = stepGlide(g, 0.04, false);
    }
    expect(last).toEqual({ pos: [10, 20, 30], target: [1, 2, 3], done: true });
  });
});
