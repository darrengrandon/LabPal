'use client';
import { useState, type FormEvent } from 'react';
import { apiFetch, ApiError, usePoll } from '../client';
import { ConfirmDialog, Dialog, Empty, Field, Notice, Skeleton } from '../ui';
import { IconBell, IconPlus, IconTrash } from '../icons';
import Link from 'next/link';
import { dateTime } from '@/lib/format';

type ChannelType = 'discord' | 'slack' | 'telegram' | 'ntfy' | 'webhook';
type LastDelivery = { ts: number; kind: string; outcome: 'sent' | 'failed' | 'simulated' | 'suppressed'; httpStatus: number | null; error: string | null };
type Channel = { id: number; name: string; type: ChannelType; enabled: boolean; config: Record<string, string>; last: LastDelivery | null };

const OUTCOME_TEXT: Record<LastDelivery['outcome'], string> = { sent: 'sent', failed: 'failed', simulated: 'simulated', suppressed: 'held for quiet hours' };
/** "Last alert: failed, HTTP 404, 23 Dec 14:02" — the channel's latest entry in the notification log. */
function lastLine(l: LastDelivery) {
  const detail = l.httpStatus !== null ? `HTTP ${l.httpStatus}` : l.outcome === 'failed' ? (l.error ?? '') : '';
  return `Last ${l.kind === 'test' ? 'test' : 'alert'}: ${OUTCOME_TEXT[l.outcome]}${detail ? `, ${detail}` : ''}, ${dateTime(l.ts)}`;
}

type ChannelSpec = { label: string; fields: { key: string; label: string; placeholder?: string; type?: string; optional?: boolean }[] };
/** Every channel type, in menu order. A record, so a new type must be added here. */
const SPECS: Record<ChannelType, ChannelSpec> = {
  discord: { label: 'Discord', fields: [{ key: 'webhookUrl', label: 'Webhook URL', placeholder: 'https://discord.com/api/webhooks/…' }] },
  slack: { label: 'Slack', fields: [{ key: 'webhookUrl', label: 'Incoming webhook URL', placeholder: 'https://hooks.slack.com/services/…' }] },
  telegram: { label: 'Telegram', fields: [{ key: 'botToken', label: 'Bot token', placeholder: '123456:ABC-xyz', type: 'password' }, { key: 'chatId', label: 'Chat id', placeholder: '-1001234567890' }] },
  ntfy: { label: 'ntfy', fields: [{ key: 'serverUrl', label: 'Server', placeholder: 'https://ntfy.sh' }, { key: 'topic', label: 'Topic', placeholder: 'homelab-alerts' }, { key: 'token', label: 'Access token', type: 'password', optional: true }] },
  webhook: { label: 'Webhook', fields: [{ key: 'url', label: 'URL (receives JSON POST)', placeholder: 'https://example.lan/hook' }] },
};
const TYPES = (Object.keys(SPECS) as ChannelType[]).map((id) => ({ id, ...SPECS[id] }));
const typeLabel = (t: ChannelType) => SPECS[t]?.label ?? t;

export function AlertsTab() {
  const { data, error, loading, refresh } = usePoll<{ channels: Channel[] }>('/api/channels', 60_000);
  const [open, setOpen] = useState(false);
  const [del, setDel] = useState<Channel | null>(null);
  const [result, setResult] = useState<{ id: number; ok: boolean; text: string } | null>(null);
  // Optimistic checkbox state while a PATCH is in flight.
  const [toggling, setToggling] = useState<Record<number, boolean>>({});
  const channels = data?.channels ?? [];

  async function test(c: Channel) {
    setResult({ id: c.id, ok: true, text: 'Sending…' });
    try {
      const r = await apiFetch<{ simulated?: boolean; status: number | null }>('/api/channels/test', { method: 'POST', json: { id: c.id } });
      setResult({ id: c.id, ok: true, text: r.simulated ? 'Demo mode: test simulated, nothing sent' : `Test alert delivered${r.status ? `, HTTP ${r.status}` : ''}` });
    } catch (e) {
      setResult({ id: c.id, ok: false, text: (e as Error).message });
    }
    await refresh();
  }

  return (
    <section className="panel" aria-labelledby="alerts-h">
      <div className="panel-head">
        <h2 id="alerts-h">Alert channels</h2>
        <span className="spacer" />
        <button type="button" className="btn" onClick={() => setOpen(true)}>
          <IconPlus />
          Add channel
        </button>
      </div>
      {error ? <div className="panel-body"><Notice tone="error">{error}</Notice></div> : null}
      {loading ? (
        <div className="panel-body"><Skeleton rows={3} /></div>
      ) : channels.length === 0 ? (
        <Empty title="No alert channels">Add Discord, Slack, Telegram, ntfy or a generic webhook, then pick it on each monitor.</Empty>
      ) : (
        <ul className="list">
          {channels.map((c) => (
            <li key={c.id}>
              <div className="list-row wrap">
                <span className="stack-sm gap-1 min-0" style={{ flex: '1 1 200px' }}>
                  <span className="truncate w-medium">{c.name}</span>
                  <span className="xsmall muted mono truncate">
                    {typeLabel(c.type)} · {Object.values(c.config).filter(Boolean)[0] ?? ''}
                  </span>
                  {result?.id === c.id ? (
                    <span className={result.ok ? 'xsmall' : 'error-text'} role="status">{result.text}</span>
                  ) : c.last ? (
                    <span className={`xsmall ${c.last.outcome === 'failed' ? 'error-text' : 'muted'}`}>{lastLine(c.last)}</span>
                  ) : null}
                </span>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={toggling[c.id] ?? c.enabled}
                    onChange={async (e) => {
                      const enabled = e.target.checked;
                      setToggling((t) => ({ ...t, [c.id]: enabled }));
                      try {
                        await apiFetch(`/api/channels/${c.id}`, { method: 'PATCH', json: { enabled } });
                        await refresh();
                      } catch (ex) {
                        setResult({ id: c.id, ok: false, text: (ex as Error).message });
                      } finally {
                        setToggling((t) => {
                          const next = { ...t };
                          delete next[c.id];
                          return next;
                        });
                      }
                    }}
                  />
                  Enabled
                </label>
                <button type="button" className="btn" onClick={() => test(c)}>
                  <IconBell />
                  Test alert
                </button>
                <button type="button" className="btn btn-ghost btn-icon" aria-label={`Delete ${c.name}`} onClick={() => setDel(c)}>
                  <IconTrash />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {channels.length ? (
        <div className="panel-foot">
          <span className="xsmall muted">Every alert and Test alert is recorded with its result.</span>
          <div className="row-wrap">
            <Link className="btn btn-ghost" href="/settings#pings">Browser pings</Link>
            <Link className="btn btn-ghost" href="/logs?tab=notifications">Notification log</Link>
          </div>
        </div>
      ) : (
        <div className="panel-foot">
          <span className="xsmall muted">Want native pings on this browser or phone?</span>
          <Link className="btn btn-ghost" href="/settings#pings">Browser pings</Link>
        </div>
      )}
      <ChannelDialog open={open} onClose={() => setOpen(false)} onSaved={() => { setOpen(false); void refresh(); }} />
      <ConfirmDialog
        open={!!del}
        title="Delete alert channel"
        body={<>Delete <strong>{del?.name}</strong>? Monitors using it stop sending there.</>}
        confirmLabel="Delete"
        danger
        onClose={() => setDel(null)}
        onConfirm={async () => {
          if (del) await apiFetch(`/api/channels/${del.id}`, { method: 'DELETE' }).catch(() => {});
          setDel(null);
          void refresh();
        }}
      />
    </section>
  );
}

function ChannelDialog({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const [type, setType] = useState<ChannelType>('discord');
  const [name, setName] = useState('');
  const [cfg, setCfg] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [lastOpen, setLastOpen] = useState(open);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) {
      setType('discord');
      setName('');
      setCfg({});
      setMsg(null);
      setFields({});
    }
  }
  const spec = SPECS[type];
  const payload = () => ({ type, name: name || spec.label, enabled: true, config: Object.fromEntries(Object.entries(cfg).filter(([k, val]) => val.trim() !== '' && spec.fields.some((f) => f.key === k))) });

  async function send(path: string, okText: string) {
    setMsg(null);
    setFields({});
    try {
      const r = await apiFetch<{ simulated?: boolean }>(path, { method: 'POST', json: payload() });
      if (path.endsWith('/test')) setMsg({ ok: true, text: r.simulated ? 'Demo mode: test simulated, nothing sent' : okText });
      else onSaved();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
      if (e instanceof ApiError && e.fields) setFields(e.fields);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add alert channel"
      footer={
        <>
          <button type="button" className="btn" onClick={() => send('/api/channels/test', 'Test alert delivered')}>
            <IconBell />
            Send test
          </button>
          <span className="spacer" />
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" form="channel-form" className="btn btn-primary">Save channel</button>
        </>
      }
   >
      <form
        id="channel-form"
        className="stack"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void send('/api/channels', '');
        }}
     >
        {msg ? <Notice tone={msg.ok ? 'info' : 'error'}>{msg.text}</Notice> : null}
        <div className="grid-2">
          <Field label="Service" htmlFor="ch-type">
            <select id="ch-type" className="select" value={type} onChange={(e) => { setType(e.target.value as ChannelType); setCfg({}); setFields({}); }}>
              {TYPES.map((t) => (
                <option key={t.id} value={t.id}>{t.label}</option>
              ))}
            </select>
          </Field>
          <Field label="Name" htmlFor="ch-name" error={fields.name}>
            <input id="ch-name" className="input" value={name} placeholder={spec.label} onChange={(e) => setName(e.target.value)} maxLength={80} />
          </Field>
        </div>
        {spec.fields.map((f) => (
          <Field key={f.key} label={f.optional ? `${f.label} (optional)` : f.label} htmlFor={`ch-${f.key}`} error={fields[f.key]}>
            <input
              id={`ch-${f.key}`}
              className="input mono"
              type={f.type ?? 'text'}
              autoComplete="off"
              placeholder={f.placeholder}
              value={cfg[f.key] ?? ''}
              aria-invalid={fields[f.key] ? true : undefined}
              onChange={(e) => setCfg({ ...cfg, [f.key]: e.target.value })}
            />
          </Field>
        ))}
      </form>
    </Dialog>
  );
}
