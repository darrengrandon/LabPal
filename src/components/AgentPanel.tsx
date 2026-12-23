import type { AgentState } from '@/server/agent';
import { BrandMark } from './icons';

export function AgentPanel({ state, interval }: { state: AgentState; interval: number }) {
  const s = state.lastOk === null ? 'pending' : state.lastOk ? 'up' : 'down';
  return (
    <main className="auth" id="main">
      <section className="panel auth-card" aria-labelledby="agent-h">
        <div className="panel-head">
          <BrandMark />
          <h1 id="agent-h" style={{ fontSize: 'var(--fs-md)' }}>LabPal agent</h1>
        </div>
        <div className="panel-body stack">
          <p className="small muted">This node runs in agent mode. It pushes telemetry to the main LabPal every {interval} s and reports round-trip latency as a remote witness.</p>
          <div className="stats">
            <div className="stat"><span className="stat-label">Server</span><span className="stat-value small break">{state.server || 'not set'}</span></div>
            <div className="stat"><span className="stat-label">Last push</span><span className="stat-value">{state.lastPushAt ? new Date(state.lastPushAt).toLocaleTimeString() : '—'}</span></div>
            <div className="stat"><span className="stat-label">Round trip</span><span className="stat-value">{state.latencyMs ?? '—'}<span className="stat-unit">ms</span></span></div>
          </div>
          <p className="status" data-s={s}>{s === 'up' ? 'Pushing' : s === 'down' ? `Failing: ${state.lastError}` : 'Starting'}</p>
        </div>
      </section>
    </main>
  );
}
