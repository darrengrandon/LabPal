import 'server-only';
import { collectPayload } from './hosts/collector';
import type { IngestPayload } from '@/lib/schemas';
import { env } from './env';
import { shared } from './global';

export type AgentState = { server: string; lastPushAt: number | null; lastOk: boolean | null; lastError: string | null; latencyMs: number | null };
const slot = shared('agent', (): { state?: AgentState } => ({}));

export function agentState(): AgentState {
  return slot.state ?? { server: env().agentServer, lastPushAt: null, lastOk: null, lastError: null, latencyMs: null };
}

/** AGENT_MODE: push local telemetry to the main instance and report round-trip latency (witness). */
export function startAgent() {
  const e = env();
  const s = (slot.state = agentState());
  if (!e.agentServer || !e.agentToken) {
    s.lastError = 'Set LABPAL_SERVER and LABPAL_TOKEN';
    console.warn('[labpal agent] LABPAL_SERVER and LABPAL_TOKEN are required');
    return;
  }
  const push = makePush({ url: new URL('/api/ingest', e.agentServer).toString(), token: e.agentToken, state: s, collect: collectPayload, fetchImpl: fetch });
  void push();
  setInterval(() => void push(), e.agentInterval * 1000).unref();
}

type PushDeps = { url: string; token: string; state: AgentState; collect: () => Promise<IngestPayload>; fetchImpl: typeof fetch };

/**
 * One push of local telemetry, recording the outcome in `state`. While a push is still running
 * (slow collection, slow or unreachable server: up to the 10 s request timeout plus collection)
 * the next tick is skipped instead of stacking a second collection on the host.
 */
export function makePush({ url, token, state: s, collect, fetchImpl }: PushDeps) {
  let busy = false;
  return async (): Promise<'sent' | 'failed' | 'busy'> => {
    if (busy) return 'busy';
    busy = true;
    try {
      const payload = await collect();
      const start = performance.now();
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ ...payload, witness: { serverLatencyMs: s.latencyMs } }),
        signal: AbortSignal.timeout(10_000),
      });
      s.latencyMs = Math.round(performance.now() - start);
      s.lastOk = res.ok;
      s.lastError = res.ok ? null : `HTTP ${res.status}`;
      return res.ok ? 'sent' : 'failed';
    } catch (err) {
      s.lastOk = false;
      s.lastError = (err as Error).message;
      s.latencyMs = null;
      return 'failed';
    } finally {
      s.lastPushAt = Date.now();
      busy = false;
    }
  };
}
