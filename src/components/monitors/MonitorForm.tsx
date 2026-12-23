'use client';
import { useState, type FormEvent } from 'react';
import type { MonitorType } from '@/lib/types';
import { apiFetch, ApiError } from '../client';
import { Dialog, Field, Notice } from '../ui';

export type MonitorFormValue = {
  name: string;
  type: MonitorType;
  config: Record<string, unknown>;
  intervalSec: number;
  timeoutMs: number;
  retries: number;
  hostId: string | null;
  isPublic: boolean;
  enabled: boolean;
  channelIds: number[];
};

const TYPES: { id: MonitorType; label: string }[] = [
  { id: 'http', label: 'HTTP(S)' },
  { id: 'tcp', label: 'TCP port' },
  { id: 'ping', label: 'Ping' },
  { id: 'dns', label: 'DNS' },
  { id: 'docker', label: 'Docker' },
];

const DEFAULTS: Record<MonitorType, Record<string, unknown>> = {
  http: { url: '', method: 'GET', expectedStatus: '200-299', keyword: '', sslExpiryDays: 14, ignoreTls: false },
  tcp: { host: '', port: '' },
  ping: { host: '' },
  dns: { hostname: '', recordType: 'A', server: '', expected: '' },
  docker: { container: '' },
};

export function emptyMonitor(): MonitorFormValue {
  return { name: '', type: 'http', config: { ...DEFAULTS.http }, intervalSec: 60, timeoutMs: 10000, retries: 2, hostId: null, isPublic: false, enabled: true, channelIds: [] };
}

type Opt = { id: string | number; name: string };

export function MonitorDialog({
  open,
  onClose,
  onSaved,
  initial,
  editId,
  hosts,
  channels,
  containers,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: (id: number) => void;
  initial: MonitorFormValue;
  editId?: number;
  hosts: Opt[];
  channels: Opt[];
  containers: string[];
}) {
  const [v, setV] = useState<MonitorFormValue>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [lastOpen, setLastOpen] = useState(open);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) {
      setV(initial);
      setErrors({});
      setFormError(null);
    }
  }

  const set = (patch: Partial<MonitorFormValue>) => setV((cur) => ({ ...cur, ...patch }));
  const setCfg = (k: string, val: unknown) => setV((cur) => ({ ...cur, config: { ...cur.config, [k]: val } }));
  const cfg = v.config;
  const err = (k: string) => errors[k];
  const inv = (k: string) => (errors[k] ? { 'aria-invalid': true as const, 'aria-describedby': `${k}-err` } : {});

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFormError(null);
    try {
      const config = { ...cfg };
      if (v.type === 'tcp') config.port = Number(config.port);
      if (v.type === 'http') config.sslExpiryDays = Number(config.sslExpiryDays);
      const r = await apiFetch<{ id: number }>(editId ? `/api/monitors/${editId}` : '/api/monitors', { method: editId ? 'PUT' : 'POST', json: { ...v, config } });
      onSaved(r.id);
    } catch (ex) {
      if (ex instanceof ApiError && ex.fields) setErrors(ex.fields);
      setFormError((ex as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const text = (key: string, label: string, opts: { placeholder?: string; hint?: string; mono?: boolean; type?: string; required?: boolean } = {}) => (
    <Field label={label} htmlFor={`m-${key}`} error={err(key)} hint={opts.hint}>
      <input
        id={`m-${key}`}
        className={`input${opts.mono ? ' mono' : ''}`}
        type={opts.type ?? 'text'}
        value={String(cfg[key] ?? '')}
        placeholder={opts.placeholder}
        required={opts.required}
        onChange={(e) => setCfg(key, e.target.value)}
        {...inv(key)}
      />
    </Field>
  );

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={editId ? 'Edit monitor' : 'New monitor'}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="monitor-form" className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : editId ? 'Save changes' : 'Create monitor'}
          </button>
        </>
      }
    >
      <form id="monitor-form" className="stack" onSubmit={submit} noValidate>
        {formError ? <Notice tone="error">{formError}</Notice> : null}
        <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="label" style={{ marginBottom: 4 }}>Type</legend>
          <div className="seg" style={{ flexWrap: 'wrap' }}>
            {TYPES.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={v.type === t.id}
                onClick={() => setV((cur) => ({ ...cur, type: t.id, config: { ...DEFAULTS[t.id] } }))}
              >
                {t.label}
              </button>
            ))}
          </div>
        </fieldset>
        <Field label="Name" htmlFor="m-name" error={err('name')}>
          <input id="m-name" className="input" value={v.name} required maxLength={80} onChange={(e) => set({ name: e.target.value })} {...inv('name')} />
        </Field>

        {v.type === 'http' ? (
          <>
            {text('url', 'URL', { placeholder: 'https://jellyfin.lan/health', mono: true, type: 'url', required: true })}
            <div className="grid-2">
              <Field label="Method" htmlFor="m-method">
                <select id="m-method" className="select" value={String(cfg.method)} onChange={(e) => setCfg('method', e.target.value)}>
                  <option>GET</option>
                  <option>HEAD</option>
                </select>
              </Field>
              {text('expectedStatus', 'Accepted status codes', { mono: true, hint: 'e.g. 200-299,301' })}
            </div>
            {text('keyword', 'Keyword (optional)', { hint: 'Check fails if the body does not contain it' })}
            <div className="grid-2">
              {text('sslExpiryDays', 'Warn on TLS expiry (days)', { type: 'number', mono: true, hint: '0 disables the check' })}
              <label className="check" style={{ alignSelf: 'end' }}>
                <input type="checkbox" checked={Boolean(cfg.ignoreTls)} onChange={(e) => setCfg('ignoreTls', e.target.checked)} />
                Ignore TLS errors
              </label>
            </div>
          </>
        ) : null}
        {v.type === 'tcp' ? (
          <div className="grid-2">
            {text('host', 'Host', { placeholder: '10.0.0.30', mono: true, required: true })}
            {text('port', 'Port', { placeholder: '445', mono: true, type: 'number', required: true })}
          </div>
        ) : null}
        {v.type === 'ping' ? text('host', 'Host', { placeholder: '10.0.0.1', mono: true, required: true }) : null}
        {v.type === 'dns' ? (
          <>
            <div className="grid-2">
              {text('hostname', 'Hostname', { placeholder: 'nas.lan', mono: true, required: true })}
              <Field label="Record" htmlFor="m-recordType">
                <select id="m-recordType" className="select" value={String(cfg.recordType)} onChange={(e) => setCfg('recordType', e.target.value)}>
                  {['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS'].map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="grid-2">
              {text('server', 'Resolver (optional)', { placeholder: '10.0.0.21', mono: true })}
              {text('expected', 'Expected value (optional)', { mono: true })}
            </div>
          </>
        ) : null}
        {v.type === 'docker' ? (
          <Field label="Container" htmlFor="m-container" error={err('container')} hint={containers.length ? undefined : 'Docker is not reachable; type the container name.'}>
            <input id="m-container" className="input mono" list="m-containers" value={String(cfg.container ?? '')} onChange={(e) => setCfg('container', e.target.value)} {...inv('container')} />
            <datalist id="m-containers">
              {containers.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
        ) : null}

        <div className="grid-2">
          <Field label="Interval (s)" htmlFor="m-interval" error={err('intervalSec')}>
            <input id="m-interval" className="input mono" type="number" min={10} value={v.intervalSec} onChange={(e) => set({ intervalSec: Number(e.target.value) })} {...inv('intervalSec')} />
          </Field>
          <Field label="Retries before down" htmlFor="m-retries" error={err('retries')} hint="Prevents false alarms">
            <input id="m-retries" className="input mono" type="number" min={0} max={10} value={v.retries} onChange={(e) => set({ retries: Number(e.target.value) })} {...inv('retries')} />
          </Field>
          <Field label="Timeout (ms)" htmlFor="m-timeout" error={err('timeoutMs')}>
            <input id="m-timeout" className="input mono" type="number" min={500} step={500} value={v.timeoutMs} onChange={(e) => set({ timeoutMs: Number(e.target.value) })} {...inv('timeoutMs')} />
          </Field>
          <Field label="Host" htmlFor="m-host" hint="Shows on this device in the rack">
            <select id="m-host" className="select" value={v.hostId ?? ''} onChange={(e) => set({ hostId: e.target.value || null })}>
              <option value="">None</option>
              {hosts.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="label" style={{ marginBottom: 4 }}>Alert channels</legend>
          {channels.length ? (
            <div className="row-wrap">
              {channels.map((c) => (
                <label key={c.id} className="check">
                  <input
                    type="checkbox"
                    checked={v.channelIds.includes(Number(c.id))}
                    onChange={(e) => set({ channelIds: e.target.checked ? [...v.channelIds, Number(c.id)] : v.channelIds.filter((x) => x !== Number(c.id)) })}
                  />
                  {c.name}
                </label>
              ))}
            </div>
          ) : (
            <span className="hint">No alert channels yet. Add one in the Alerts tab.</span>
          )}
        </fieldset>
        <div className="row-wrap">
          <label className="check">
            <input type="checkbox" checked={v.isPublic} onChange={(e) => set({ isPublic: e.target.checked })} />
            Show on public status page
          </label>
          <label className="check">
            <input type="checkbox" checked={v.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
            Active
          </label>
        </div>
      </form>
    </Dialog>
  );
}
