import 'server-only';
import type { CheckResult } from '@/server/monitor/checks/types';

/** Small deterministic PRNG (mulberry32) so seeded history is stable. */
export function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Simulated check for demo monitors. Profile format "<kind>:<baseLatencyMs>".
 *  healthy — always up, small jitter
 *  slow    — degraded: high latency, ~12% failures (pending, sometimes down)
 *  down    — always failing
 */
export function simulateCheck(profile: string, now: number, rand: () => number = Math.random): CheckResult {
  const [kind, baseStr] = profile.split(':');
  const base = Number(baseStr) || 30;
  if (kind === 'down') return { ok: false, latencyMs: null, message: 'connect ECONNREFUSED 10.0.0.31:9000' };
  if (kind === 'slow') {
    // Failures cluster: a bad streak every few hours.
    const phase = Math.floor(now / 600_000) % 17;
    const fail = phase === 3 ? rand() < 0.75 : rand() < 0.04;
    if (fail) return { ok: false, latencyMs: null, message: 'Timed out after 5000 ms' };
    return { ok: true, latencyMs: Math.round(base * (0.8 + rand() * 1.4)), message: 'HTTP 200' };
  }
  return { ok: true, latencyMs: Math.round(base * (0.85 + rand() * 0.4)), message: kind === 'dns' ? '10.0.0.1' : 'HTTP 200' };
}
