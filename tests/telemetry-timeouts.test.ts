import { afterEach, describe, expect, it, vi } from 'vitest';
import { bounded } from '@/lib/timeout';

// A hung NFS/SMB mount makes df / lsblk / smartctl block forever. Telemetry must still arrive.
const never = <T,>() => new Promise<T>(() => undefined);

vi.mock('systeminformation', () => ({
  currentLoad: async () => ({ currentLoad: 12 }),
  mem: async () => ({ active: 1, total: 2 }),
  cpuTemperature: () => never(),
  networkStats: async () => [],
  fsSize: () => never(), // the stuck df
  time: async () => ({ uptime: 5 }),
  cpu: () => never(),
  memLayout: () => never(),
  networkInterfaces: () => never(),
  cpuCurrentSpeed: () => never(),
  system: () => never(),
  chassis: () => never(),
  osInfo: () => never(),
  diskLayout: () => never(),
  blockDevices: () => never(),
  graphics: () => never(),
}));
vi.mock('@/server/hosts/hwmon', () => ({ readHwmon: () => never(), pickCpuTemp: () => null }));
vi.mock('@/server/hosts/smart', () => ({ readSmart: () => never() }));

afterEach(() => vi.useRealTimers());

describe('bounded', () => {
  it('resolves with the value, or the fallback on error or timeout, and never rejects', async () => {
    vi.useFakeTimers();
    expect(await bounded(Promise.resolve(1), 100, 0)).toBe(1);
    expect(await bounded(Promise.reject(new Error('x')), 100, 0)).toBe(0);
    const slow = bounded(never<number>(), 100, -1);
    await vi.advanceTimersByTimeAsync(100);
    expect(await slow).toBe(-1);
    expect(vi.getTimerCount()).toBe(0); // no timer left behind
  });
});

describe('telemetry with every slow source hung', () => {
  it('collectTelemetry still resolves within its budget, with what it could read', async () => {
    vi.useFakeTimers();
    const { collectTelemetry } = await import('@/server/hosts/collector');
    let done: Awaited<ReturnType<typeof collectTelemetry>> | null = null;
    void collectTelemetry().then((t) => (done = t));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(done).not.toBeNull();
    expect(done!).toMatchObject({ cpu: 12, memUsed: 1, memTotal: 2 });
  });

  it('the static host facts and the storage report also give up instead of waiting forever', async () => {
    vi.useFakeTimers();
    const { collectPayload } = await import('@/server/hosts/collector');
    const { readStorage } = await import('@/server/hosts/storage');
    const results: unknown[] = [];
    void collectPayload().then((r) => results.push(r));
    void readStorage().then((r) => results.push(r));
    await vi.advanceTimersByTimeAsync(120_000);
    expect(results).toHaveLength(2);
  });
});
