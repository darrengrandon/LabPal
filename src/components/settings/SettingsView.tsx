'use client';
import { useState, type FormEvent } from 'react';
import { ARCHETYPES, type HostView, type RackView } from '@/lib/types';
import { ago } from '@/lib/format';
import { apiFetch, ApiError, signOut, usePoll, useNow } from '../client';
import { ConfirmDialog, Empty, Field, Notice, Skeleton, StatusLabel } from '../ui';
import { BackupSection } from './BackupSection';
import { RackSlots } from './RackEditor';
import { IconCopy, IconLogout, IconPlus, IconRack, IconRefresh, IconTrash } from '../icons';

type Settings = { dockerActions: boolean; allowLinkLocal: boolean; statusTitle: string; statusDescription: string; ingestToken: string; storageRoot: string; dataDir: string; demo: boolean };

export function SettingsView() {
  const s = usePoll<Settings>('/api/settings', 60_000);
  const h = usePoll<{ hosts: HostView[]; racks: RackView[] }>('/api/hosts', 15_000);
  return (
    <div className="page" style={{ maxWidth: 960 }}>
      <div className="page-head">
        <h1>Settings</h1>
      </div>
      {s.error ? <Notice tone="error">{s.error}</Notice> : null}
      <HostsSection data={h.data} loading={h.loading} refresh={h.refresh} />
      {s.data ? (
        <>
          <GeneralSection s={s.data} refresh={s.refresh} />
          <BackupSection demo={s.data.demo} />
          <AgentSection s={s.data} refresh={s.refresh} />
          {!s.data.demo ? <PasswordSection /> : null}
        </>
      ) : (
        <div className="panel panel-body"><Skeleton rows={6} /></div>
      )}
    </div>
  );
}

function HostsSection({ data, loading, refresh }: { data?: { hosts: HostView[]; racks: RackView[] }; loading: boolean; refresh: () => Promise<void> }) {
  const now = useNow(15_000);
  const [msg, setMsg] = useState<string | null>(null);
  const [removing, setRemoving] = useState<HostView | null>(null);
  const [rackOpen, setRackOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const send = async (url: string, body: Record<string, unknown>) => {
    setMsg(null);
    setBusy(true);
    try {
      await apiFetch(url, { method: 'PATCH', json: body });
      await refresh();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const patch = (id: string, body: Record<string, unknown>) => send(`/api/hosts/${encodeURIComponent(id)}`, body);
  const patchRack = (id: string, body: Record<string, unknown>) => send(`/api/racks/${encodeURIComponent(id)}`, body);
  return (
    <section className="panel" aria-labelledby="hosts-h">
      <div className="panel-head">
        <h2 id="hosts-h">Hardware</h2>
        <span className="spacer" />
        <button type="button" className="btn" onClick={() => setRackOpen((v) => !v)} aria-expanded={rackOpen}>
          <IconPlus />
          Add rack
        </button>
      </div>
      {msg ? <div className="panel-body"><Notice tone="error">{msg}</Notice></div> : null}
      {rackOpen ? <RackForm onDone={() => { setRackOpen(false); void refresh(); }} /> : null}
      {loading || !data ? (
        <div className="panel-body"><Skeleton rows={4} /></div>
      ) : data.hosts.length === 0 && data.racks.length === 0 ? (
        <Empty title="No hardware yet">This server appears within 15 seconds of starting. Add a rack here to place rack-mount servers.</Empty>
      ) : (
        <ul className="list">
          {data.racks.map((r) => (
            <li key={r.id} className="panel-body stack-sm" style={{ borderBottom: 'var(--hair)' }}>
              <div className="row-wrap">
                <span className="grow rack-title">
                  <strong>{r.name}</strong> <span className="muted small num">{r.width}″ · {r.units}U</span>
                </span>
                <div className="seg" role="group" aria-label={`${r.name} frame`}>
                  {(['19', '10'] as const).map((w) => (
                    <button key={w} type="button" aria-pressed={r.width === w} disabled={busy} onClick={() => r.width !== w && patchRack(r.id, { width: w })}>
                      {w}″
                    </button>
                  ))}
                </div>
                <button type="button" className="btn btn-ghost" aria-expanded={editing === r.id} aria-controls={`slots-${r.id}`} onClick={() => setEditing(editing === r.id ? null : r.id)}>
                  <IconRack />
                  Slots
                </button>
                <button type="button" className="btn btn-ghost" onClick={async () => { await apiFetch(`/api/racks/${r.id}`, { method: 'DELETE' }).catch(() => {}); void refresh(); }}>
                  <IconTrash />
                  Remove rack
                </button>
              </div>
              {editing === r.id ? <RackSlots rack={r} racks={data.racks} hosts={data.hosts} patch={patch} busy={busy} /> : null}
            </li>
          ))}
          {data.hosts.map((host) => {
            const rackable = ARCHETYPES.find((a) => a.id === host.archetype)?.rack;
            return (
              <li key={host.id} className="panel-body stack-sm" style={{ borderBottom: 'var(--hair)' }}>
                <div className="row-wrap">
                  <strong className="truncate">{host.name}</strong>
                  <StatusLabel s={host.status} />
                  <span className="xsmall muted">{host.source === 'local' ? 'this server' : host.source} · seen {ago(host.lastSeen, now)}</span>
                  <span className="spacer" />
                  {host.source === 'agent' ? (
                    <button type="button" className="btn btn-ghost" onClick={() => setRemoving(host)}>
                      <IconTrash />
                      Remove
                    </button>
                  ) : null}
                </div>
                <div className="grid-2">
                  <Field label="Name" htmlFor={`hn-${host.id}`}>
                    <input id={`hn-${host.id}`} className="input" defaultValue={host.name} maxLength={80} onBlur={(e) => e.target.value.trim() && e.target.value !== host.name && patch(host.id, { name: e.target.value.trim() })} />
                  </Field>
                  <Field label="3D model" htmlFor={`ha-${host.id}`}>
                    <select id={`ha-${host.id}`} className="select" value={host.archetype} onChange={(e) => patch(host.id, { archetype: e.target.value })}>
                      {ARCHETYPES.map((a) => (
                        <option key={a.id} value={a.id}>{a.label}</option>
                      ))}
                    </select>
                  </Field>
                  {rackable ? (
                    <>
                      <Field label="Rack" htmlFor={`hr-${host.id}`}>
                        <select id={`hr-${host.id}`} className="select" value={host.rackId ?? ''} onChange={(e) => patch(host.id, { rackId: e.target.value || null })}>
                          <option value="">Automatic</option>
                          {data.racks.map((r) => (
                            <option key={r.id} value={r.id}>{r.name}</option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Slot (U, from bottom)" htmlFor={`hu-${host.id}`} hint={host.rackId ? undefined : 'Choose a rack first'}>
                        <input
                          key={`${host.rackId}-${host.rackU}`}
                          id={`hu-${host.id}`}
                          className="input mono"
                          type="number"
                          min={1}
                          max={52}
                          defaultValue={host.rackU ?? ''}
                          placeholder="auto"
                          disabled={!host.rackId}
                          aria-describedby={host.rackId ? undefined : `hu-${host.id}-hint`}
                          onBlur={(e) => {
                            const next = e.target.value ? Number(e.target.value) : null;
                            if (next !== host.rackU) void patch(host.id, { rackU: next });
                          }}
                        />
                      </Field>
                    </>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <ConfirmDialog
        open={!!removing}
        title="Remove host"
        body={<>Remove <strong>{removing?.name}</strong>? It reappears if its agent keeps pushing.</>}
        confirmLabel="Remove"
        danger
        onClose={() => setRemoving(null)}
        onConfirm={async () => {
          if (removing) await apiFetch(`/api/hosts/${encodeURIComponent(removing.id)}`, { method: 'DELETE' }).catch(() => {});
          setRemoving(null);
          void refresh();
        }}
      />
    </section>
  );
}

function RackForm({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState('Rack');
  const [width, setWidth] = useState<'19' | '10'>('19');
  const [units, setUnits] = useState(12);
  const [err, setErr] = useState<string | null>(null);
  return (
    <form
      className="panel-body stack"
      style={{ borderBottom: 'var(--hair)' }}
      onSubmit={async (e: FormEvent) => {
        e.preventDefault();
        try {
          await apiFetch('/api/racks', { method: 'POST', json: { name, width, units } });
          onDone();
        } catch (ex) {
          setErr((ex as Error).message);
        }
      }}
   >
      {err ? <Notice tone="error">{err}</Notice> : null}
      <div className="grid-2">
        <Field label="Rack name" htmlFor="rk-name">
          <input id="rk-name" className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} />
        </Field>
        <Field label="Width" htmlFor="rk-width">
          <select id="rk-width" className="select" value={width} onChange={(e) => setWidth(e.target.value as '19' | '10')}>
            <option value="19">19 inch</option>
            <option value="10">10 inch</option>
          </select>
        </Field>
        <Field label="Height (U)" htmlFor="rk-units">
          <input id="rk-units" className="input mono" type="number" min={4} max={52} value={units} onChange={(e) => setUnits(Number(e.target.value))} />
        </Field>
      </div>
      <div>
        <button type="submit" className="btn btn-primary">Create rack</button>
      </div>
    </form>
  );
}

function GeneralSection({ s, refresh }: { s: Settings; refresh: () => Promise<void> }) {
  const [title, setTitle] = useState(s.statusTitle);
  const [description, setDescription] = useState(s.statusDescription);
  const [saved, setSaved] = useState<{ ok: boolean; text: string } | null>(null);
  // Optimistic checkbox state while the PATCH is in flight.
  const [actions, setActions] = useState<boolean | null>(null);
  const [linkLocal, setLinkLocal] = useState<boolean | null>(null);
  const save = async (body: Partial<Settings>, text: string) => {
    try {
      await apiFetch('/api/settings', { method: 'PATCH', json: body });
      setSaved({ ok: true, text });
      await refresh();
    } catch (e) {
      setSaved({ ok: false, text: (e as Error).message });
    }
  };
  return (
    <section className="panel" aria-labelledby="gen-h">
      <div className="panel-head">
        <h2 id="gen-h">General</h2>
      </div>
      <div className="panel-body stack">
        {saved ? <Notice tone={saved.ok ? 'info' : 'error'}>{saved.text}</Notice> : null}
        <label className="check items-start">
          <input
            type="checkbox"
            checked={actions ?? s.dockerActions}
            onChange={async (e) => {
              const on = e.target.checked;
              setActions(on);
              await save({ dockerActions: on }, on ? 'Container actions enabled.' : 'Container actions disabled.');
              setActions(null);
            }}
            className="check-top"
          />
          <span>
            Allow container start, stop, restart and prune
            <span className="hint block">Off by default. Anyone signed in to LabPal can then control containers on this host.</span>
          </span>
        </label>
        <label className="check items-start">
          <input
            type="checkbox"
            checked={linkLocal ?? s.allowLinkLocal}
            onChange={async (e) => {
              const on = e.target.checked;
              setLinkLocal(on);
              await save({ allowLinkLocal: on }, on ? 'Link-local targets allowed.' : 'Link-local targets blocked.');
              setLinkLocal(null);
            }}
            className="check-top"
          />
          <span>
            Allow checks and alerts to reach link-local addresses
            <span className="hint block">Off by default. 169.254.x.x and fe80:: include cloud metadata services, which hand out credentials on cloud hosts. LAN, loopback and Tailscale addresses are always allowed.</span>
          </span>
        </label>
        <form
 className="row-wrap items-end-row"
 
 onSubmit={(e) => {
            e.preventDefault();
            void save({ statusTitle: title }, 'Status page title saved.');
          }}
       >
          <div style={{ flex: '1 1 240px' }}>
            <Field label="Public status page title" htmlFor="st-title">
              <input id="st-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} required />
            </Field>
          </div>
          <button type="submit" className="btn">Save title</button>
          <a className="btn btn-ghost" href="/status" target="_blank" rel="noopener">Open /status</a>
        </form>
        <form
          className="row-wrap items-end-row"
          onSubmit={(e) => {
            e.preventDefault();
            void save({ statusDescription: description }, description.trim() ? 'Status page description saved.' : 'Status page description removed.');
          }}
        >
          <div style={{ flex: '1 1 240px' }}>
            <Field label="Status page description" htmlFor="st-desc" hint="Shown under the title, e.g. what is monitored and where to report a problem. Up to 280 characters; leave empty for none.">
              <textarea id="st-desc" className="input" aria-describedby="st-desc-hint" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={280} />
            </Field>
          </div>
          <button type="submit" className="btn">Save description</button>
        </form>
        <dl className="small dl-grid">
          <dt className="muted">Storage root</dt>
          <dd className="mono break m-0">{s.storageRoot}</dd>
          <dt className="muted">Data directory</dt>
          <dd className="mono break m-0">{s.dataDir}</dd>
        </dl>
      </div>
    </section>
  );
}

function AgentSection({ s, refresh }: { s: Settings; refresh: () => Promise<void> }) {
  const [copied, setCopied] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://labpal.lan:3000';
  const snippet = `docker run -d --name labpal-agent --restart unless-stopped \\\n  -e AGENT_MODE=true \\\n  -e LABPAL_SERVER=${origin} \\\n  -e LABPAL_TOKEN=${s.ingestToken} \\\n  labpal:latest`;
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(`${what} copied.`);
    } catch {
      setCopied('Copy failed: select the text manually.');
    }
  };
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

function PasswordSection() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  return (
    <section className="panel" aria-labelledby="pw-h">
      <div className="panel-head">
        <h2 id="pw-h">Account</h2>
        <span className="spacer" />
        <button
          type="button"
          className="btn btn-ghost"
          onClick={signOut}
       >
          <IconLogout />
          Sign out
        </button>
      </div>
      <form
        className="panel-body stack"
        onSubmit={async (e) => {
          e.preventDefault();
          setMsg(null);
          setFields({});
          try {
            await apiFetch('/api/auth/password', { method: 'POST', json: { current, next } });
            setMsg({ ok: true, text: 'Password changed. Other sessions are signed out.' });
            setCurrent('');
            setNext('');
          } catch (ex) {
            setMsg({ ok: false, text: (ex as Error).message });
            if (ex instanceof ApiError && ex.fields) setFields(ex.fields);
          }
        }}
     >
        {msg ? <Notice tone={msg.ok ? 'info' : 'error'}>{msg.text}</Notice> : null}
        <div className="grid-2">
          <Field label="Current password" htmlFor="pw-cur" error={fields.current}>
            <input id="pw-cur" className="input" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
          </Field>
          <Field label="New password" htmlFor="pw-new" error={fields.next} hint="At least 8 characters">
            <input id="pw-new" className="input" type="password" autoComplete="new-password" minLength={8} value={next} onChange={(e) => setNext(e.target.value)} required />
          </Field>
        </div>
        <div>
          <button type="submit" className="btn btn-primary">Change password</button>
        </div>
      </form>
    </section>
  );
}
