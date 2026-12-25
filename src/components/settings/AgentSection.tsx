'use client';
import { useState } from 'react';
import { apiFetch, useCopy, useHydrated } from '../client';
import { ConfirmDialog, Field } from '../ui';
import { IconCopy, IconRefresh } from '../icons';
import type { Settings } from './types';

export function AgentSection({ s, refresh }: { s: Settings; refresh: () => Promise<void> }) {
  const { copied, copy } = useCopy();
  const hydrated = useHydrated();
  const [confirm, setConfirm] = useState(false);
  const origin = hydrated ? window.location.origin : 'http://labpal.lan:3000';
  const snippet = `docker run -d --name labpal-agent --restart unless-stopped \\\n  -e AGENT_MODE=true \\\n  -e LABPAL_SERVER=${origin} \\\n  -e LABPAL_TOKEN=${s.ingestToken} \\\n  labpal:latest`;
  return (
    <section className="panel" aria-labelledby="agent-h">
      <div className="panel-head">
        <h2 id="agent-h">Agents</h2>
      </div>
      <div className="panel-body stack">
        <p className="small muted">Run LabPal with <code>AGENT_MODE=true</code> on another machine (a Pi, a NAS) to push its telemetry here every 15 s. If it stops reporting for a minute, it shows as down. The image is built from this repository (<code>docker build -t labpal .</code>).</p>
        <Field label="Ingest token" htmlFor="ingest-token">
          <div className="row">
            <input id="ingest-token" className="input mono" readOnly value={s.ingestToken} onFocus={(e) => e.target.select()} />
            <button type="button" className="btn btn-icon" aria-label="Copy token" onClick={() => copy(s.ingestToken, 'Token')}>
              <IconCopy />
            </button>
          </div>
        </Field>
        <pre className="log-view" style={{ height: 'auto', border: 'var(--hair)', borderRadius: 'var(--r-1)' }} tabIndex={0} aria-label="Agent docker command">{snippet}</pre>
        <div className="row-wrap">
          <button type="button" className="btn" onClick={() => copy(snippet, 'Command')}>
            <IconCopy />
            Copy command
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => setConfirm(true)} disabled={s.demo} title={s.demo ? 'Not available in demo mode' : undefined}>
            <IconRefresh />
            Regenerate token
          </button>
          {copied ? <span className="small" role="status">{copied}</span> : null}
        </div>
      </div>
      <ConfirmDialog
        open={confirm}
        title="Regenerate ingest token"
        body="Every running agent stops reporting until you give it the new token."
        confirmLabel="Regenerate"
        danger
        onClose={() => setConfirm(false)}
        onConfirm={async () => {
          await apiFetch('/api/settings/token', { method: 'POST' }).catch(() => {});
          setConfirm(false);
          void refresh();
        }}
      />
    </section>
  );
}
