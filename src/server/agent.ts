import 'server-only';
import { collectPayload } from './hosts/collector';
import { env } from './env';

export type AgentState = { server: string; lastPushAt: number | null; lastOk: boolean | null; lastError: string | null; latencyMs: number | null };
const g = globalThis as unknown as { __labpalAgent?: AgentState };

export function agentState(): AgentState {
  return g.__labpalAgent ?? { server: env().agentServer, lastPushAt: null, lastOk: null, lastError: null, latencyMs: null };
}

/** AGENT_MODE: push local telemetry to the main instance and report round-trip latency (witness). */
export function startAgent() {
  const e = env();
  g.__labpalAgent = agentState();
  if (!e.agentServer || !e.agentToken) {
    g.__labpalAgent.lastError = 'Set LABPAL_SERVER and LABPAL_TOKEN';
    console.warn('[labpal agent] LABPAL_SERVER and LABPAL_TOKEN are required');
    return;
  }
  const url = new URL('/api/ingest', e.agentServer).toString();
  const push = async () => {
    const s = g.__labpalAgent!;
    try {
      const payload = await collectPayload();
      const start = performance.now();
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${e.agentToken}` },
        body: JSON.stringify({ ...payload, witness: { serverLatencyMs: s.latencyMs } }),
        signal: AbortSignal.timeout(10_000),
      });
      s.latencyMs = Math.round(performance.now() - start);
      s.lastOk = res.ok;
      s.lastError = res.ok ? null : `HTTP ${res.status}`;
    } catch (err) {
      s.lastOk = false;
      s.lastError = (err as Error).message;
      s.latencyMs = null;
    }
    s.lastPushAt = Date.now();
  };
  void push();
  setInterval(push, e.agentInterval * 1000).unref();
}
