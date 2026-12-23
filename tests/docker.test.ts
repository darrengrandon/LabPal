import { afterEach, describe, expect, it, vi } from 'vitest';
import { RealDocker } from '@/server/docker/real';

describe('RealDocker.available', () => {
  afterEach(() => vi.useRealTimers());

  it('returns false when the socket does not exist, without an unhandled rejection', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (e: unknown) => unhandled.push(e);
    process.on('unhandledRejection', onUnhandled);
    try {
      const d = new RealDocker('/nonexistent/labpal-test.sock');
      expect(await d.available()).toBe(false);
      await new Promise((r) => setTimeout(r, 50));
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('times out a ping that never answers', async () => {
    vi.useFakeTimers();
    const unhandled: unknown[] = [];
    const onUnhandled = (e: unknown) => unhandled.push(e);
    process.on('unhandledRejection', onUnhandled);
    try {
      const d = new RealDocker('/nonexistent/labpal-test.sock');
      (d as unknown as { d: { ping: () => Promise<unknown> } }).d.ping = () => new Promise(() => {});
      const p = d.available();
      await vi.advanceTimersByTimeAsync(2500);
      expect(await p).toBe(false);
      vi.useRealTimers();
      await new Promise((r) => setTimeout(r, 20));
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });
});
