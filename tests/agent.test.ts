import { describe, expect, it, vi } from 'vitest';
import { makePush, type AgentState } from '@/server/agent';

const state = (): AgentState => ({ server: 'http://main', lastPushAt: null, lastOk: null, lastError: null, latencyMs: null });
const payload = { hostId: 'h', name: 'h', archetype: 'sbc', model: '', os: '', arch: 'arm64', ip: '', telemetry: {} } as never;

describe('agent push', () => {
  it('a slow push is never overlapped by the next tick', async () => {
    let release!: () => void;
    const collect = vi.fn(async () => payload).mockImplementationOnce(() => new Promise<typeof payload>((r) => (release = () => r(payload))));
    const fetchImpl = vi.fn(async () => new Response(null, { status: 202 }));
    const s = state();
    const push = makePush({ url: 'http://main/api/ingest', token: 't', state: s, collect, fetchImpl: fetchImpl as unknown as typeof fetch });
    const first = push();
    expect(await push()).toBe('busy');
    expect(await push()).toBe('busy');
    release();
    expect(await first).toBe('sent');
    expect(collect).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(s).toMatchObject({ lastOk: true, lastError: null });
    expect(await push()).toBe('sent'); // free again afterwards
    expect(collect).toHaveBeenCalledTimes(2);
  });

  it('a failing or unreachable server is recorded, and the next tick still runs', async () => {
    const s = state();
    const fetchImpl = vi.fn().mockResolvedValueOnce(new Response(null, { status: 503 })).mockRejectedValueOnce(new Error('connect ECONNREFUSED')).mockResolvedValueOnce(new Response(null, { status: 202 }));
    const push = makePush({ url: 'http://main/api/ingest', token: 't', state: s, collect: async () => payload, fetchImpl: fetchImpl as unknown as typeof fetch });
    await push();
    expect(s).toMatchObject({ lastOk: false, lastError: 'HTTP 503' });
    await push();
    expect(s).toMatchObject({ lastOk: false, lastError: 'connect ECONNREFUSED', latencyMs: null });
    await push();
    expect(s).toMatchObject({ lastOk: true, lastError: null });
    expect(s.lastPushAt).not.toBeNull();
  });

  it('a collection failure is recorded instead of crashing the loop', async () => {
    const s = state();
    const push = makePush({ url: 'u', token: 't', state: s, collect: async () => Promise.reject(new Error('si exploded')), fetchImpl: vi.fn() as unknown as typeof fetch });
    expect(await push()).toBe('failed');
    expect(s.lastError).toBe('si exploded');
  });
});
