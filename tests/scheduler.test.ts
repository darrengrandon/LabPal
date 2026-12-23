import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Scheduler, type SchedMonitor } from '@/server/monitor/scheduler';

describe('Scheduler', () => {
  beforeEach(() => vi.useFakeTimers({ now: 0 }));
  afterEach(() => vi.useRealTimers());

  it('runs each enabled monitor at its interval', async () => {
    const list: SchedMonitor[] = [
      { id: 1, intervalSec: 10, enabled: true },
      { id: 2, intervalSec: 30, enabled: true },
      { id: 3, intervalSec: 10, enabled: false },
    ];
    const runs: number[] = [];
    const s = new Scheduler({ load: () => list, run: async (id) => void runs.push(id), now: () => Date.now() });
    s.start();
    await vi.advanceTimersByTimeAsync(60_000);
    s.stop();
    expect(runs.filter((x) => x === 1)).toHaveLength(7); // t=0,10..60
    expect(runs.filter((x) => x === 2)).toHaveLength(3); // t=0,30,60
    expect(runs).not.toContain(3);
  });

  it('never overlaps a slow check with itself', async () => {
    let active = 0;
    let maxActive = 0;
    let count = 0;
    const s = new Scheduler({
      load: () => [{ id: 1, intervalSec: 10, enabled: true }],
      run: () =>
        new Promise<void>((r) => {
          active++;
          count++;
          maxActive = Math.max(maxActive, active);
          setTimeout(() => {
            active--;
            r();
          }, 25_000);
        }),
      now: () => Date.now(),
    });
    s.start();
    await vi.advanceTimersByTimeAsync(100_000);
    s.stop();
    expect(maxActive).toBe(1);
    // runs start at 0, 25, 50, 75 (and possibly 100 s): never every 10 s
    expect(count).toBeGreaterThanOrEqual(4);
    expect(count).toBeLessThanOrEqual(5);
  });

  it('respects the concurrency cap', async () => {
    const list = Array.from({ length: 20 }, (_, i) => ({ id: i + 1, intervalSec: 60, enabled: true }));
    const s = new Scheduler({ load: () => list, run: () => new Promise(() => {}), maxConcurrent: 5, now: () => Date.now() });
    s.tick();
    expect(s.inFlight()).toBe(5);
  });

  it('picks up added monitors and drops removed ones', async () => {
    let list: SchedMonitor[] = [{ id: 1, intervalSec: 10, enabled: true }];
    const runs: number[] = [];
    const s = new Scheduler({ load: () => list, run: async (id) => void runs.push(id), now: () => Date.now() });
    s.start();
    await vi.advanceTimersByTimeAsync(1000);
    list = [{ id: 2, intervalSec: 10, enabled: true }];
    await vi.advanceTimersByTimeAsync(30_000);
    s.stop();
    expect(runs.filter((x) => x === 1)).toHaveLength(1);
    expect(runs.filter((x) => x === 2).length).toBeGreaterThanOrEqual(3);
  });

  it('runSoon triggers a check on the next tick', async () => {
    const runs: number[] = [];
    const s = new Scheduler({ load: () => [{ id: 1, intervalSec: 3600, enabled: true }], run: async (id) => void runs.push(id), now: () => Date.now() });
    s.start();
    await vi.advanceTimersByTimeAsync(5000);
    s.runSoon(1);
    await vi.advanceTimersByTimeAsync(1000);
    s.stop();
    expect(runs).toEqual([1, 1]);
  });

  it('reports run errors without stopping', async () => {
    const errors: number[] = [];
    const s = new Scheduler({
      load: () => [{ id: 9, intervalSec: 10, enabled: true }],
      run: async () => {
        throw new Error('boom');
      },
      onError: (id) => errors.push(id),
      now: () => Date.now(),
    });
    s.start();
    await vi.advanceTimersByTimeAsync(20_000);
    s.stop();
    expect(errors.length).toBe(3);
  });
});
