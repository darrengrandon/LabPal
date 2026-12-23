'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { MonitorView, MonitorType } from '@/lib/types';
import { ago, duration, ms, pct } from '@/lib/format';
import { apiFetch, useHydrated, usePoll, useNow } from '../client';
import { LocalTime } from '../LocalTime';
import { ConfirmDialog, Empty, Notice, Stat, StatusLabel, TableWrap } from '../ui';
import { Beats, LineChart } from '../charts';
import { IconChevron, IconCopy, IconEdit, IconPause, IconPlay, IconRefresh, IconTrash } from '../icons';
import { MonitorDialog } from './MonitorForm';
import { monitorStatus } from './MonitorsView';

type Detail = {
  monitor: MonitorView;
  config: Record<string, unknown>;
  timeoutMs: number;
  latency: { ts: number; latencyMs: number | null; status: string }[];
  incidents: { id: number; startedAt: number; resolvedAt: number | null; cause: string }[];
  channelIds: number[];
  /** Server time when this payload was built (keeps relative times hydration-safe). */
  now: number;
};
type Opt = { id: string | number; name: string };

export function MonitorDetailView({ id, initial, options }: { id: number; initial: Detail; options: { hosts: Opt[]; channels: Opt[]; containers: string[] } }) {
  const router = useRouter();
  const { data, error, refresh } = usePoll<Detail>(`/api/monitors/${id}`, 10_000, initial);
  const now = useNow(10_000, initial.now);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [runMsg, setRunMsg] = useState<string | null>(null);
  const d = data ?? initial;
  const m = d.monitor;
  const avg = (() => {
    const v = d.latency.map((p) => p.latencyMs).filter((x): x is number => x !== null);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  })();
  const certDays = m.sslExpiresAt ? Math.floor((m.sslExpiresAt - now) / 86_400_000) : null;

  async function act(kind: 'run' | 'pause' | 'resume') {
    setBusy(kind);
    setRunMsg(null);
    try {
      if (kind === 'run') {
        const r = await apiFetch<{ result: { ok: boolean; message: string; latencyMs: number | null } | null }>(`/api/monitors/${id}/run`, { method: 'POST' });
        if (r.result) setRunMsg(`${r.result.ok ? 'Passed' : 'Failed'}: ${r.result.message}${r.result.latencyMs !== null ? ` (${ms(r.result.latencyMs)} ms)` : ''}`);
      } else {
        await apiFetch(`/api/monitors/${id}`, { method: 'PATCH', json: { enabled: kind === 'resume' } });
      }
      await refresh();
    } catch (e) {
      setRunMsg((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="page">
      <nav aria-label="Breadcrumb" className="crumbs">
        <Link href="/monitors">Monitors</Link>
        <IconChevron width={14} height={14} aria-hidden />
        <span aria-current="page" className="truncate crumb-current">{m.name}</span>
      </nav>
      <div className="page-head">
        <div className="stack-sm gap-1 min-0">
          <div className="row-wrap">
            <h1 className="break">{m.name}</h1>
            <StatusLabel s={monitorStatus(m)} />
          </div>
          <p className="sub mono break">
            {m.type.toUpperCase()} · {m.target}
          </p>
        </div>
        <span className="spacer" />
        <div className="row-wrap">
          <button type="button" className="btn" onClick={() => act('run')} disabled={!m.enabled || busy !== null}>
            <IconRefresh />
            {busy === 'run' ? 'Checking…' : 'Check now'}
          </button>
          {m.enabled ? (
            <button type="button" className="btn" onClick={() => act('pause')} disabled={busy !== null}>
              <IconPause />
              Pause
            </button>
          ) : (
            <button type="button" className="btn" onClick={() => act('resume')} disabled={busy !== null}>
              <IconPlay />
              Resume
            </button>
          )}
          <button type="button" className="btn" onClick={() => setEditing(true)}>
            <IconEdit />
            Edit
          </button>
          <button type="button" className="btn btn-danger" onClick={() => setDeleting(true)}>
            <IconTrash />
            Delete
          </button>
        </div>
      </div>
      {error ? <Notice tone="error">Could not refresh: {error}</Notice> : null}
      {runMsg ? <Notice tone={runMsg.startsWith('Passed') ? 'info' : 'warn'}>{runMsg}</Notice> : null}
      {m.status !== 'up' && m.lastMessage && m.enabled ? (
        <Notice tone={m.status === 'down' ? 'error' : 'warn'}>
          Last result: <span className="mono">{m.lastMessage}</span>
          {m.status === 'pending' ? ` · retry ${m.failCount} of ${m.retries}` : ''}
        </Notice>
      ) : null}

      <div className="stats">
        <Stat label="Latency" value={ms(m.lastLatencyMs)} unit="ms" />
        <Stat label="Avg 24 h" value={ms(avg)} unit="ms" />
        <Stat label="Uptime 24 h" value={pct(m.uptime.d1, 2)} unit="%" />
        <Stat label="Uptime 7 d" value={pct(m.uptime.d7, 2)} unit="%" />
        <Stat label="Uptime 30 d" value={pct(m.uptime.d30, 2)} unit="%" />
        {certDays !== null ? <Stat label="TLS cert" value={certDays} unit="days left" /> : <Stat label="Interval" value={duration(m.intervalSec)} />}
        <Stat label="Last check" value={ago(m.lastCheckAt, now)} />
      </div>

      <section className="panel" aria-labelledby="beats-h">
        <div className="panel-head">
          <h2 id="beats-h">Recent checks</h2>
          <span className="spacer" />
          <span className="xsmall muted">every {duration(m.intervalSec)} · {m.retries} {m.retries === 1 ? 'retry' : 'retries'}</span>
        </div>
        <div className="panel-body">
          {m.beats.length ? <Beats beats={m.beats} label={`${m.name} heartbeats`} /> : <p className="small muted">No checks yet. The first runs within a few seconds.</p>}
        </div>
      </section>

      <section className="panel" aria-labelledby="lat-h">
        <div className="panel-head">
          <h2 id="lat-h">Response time, 24 h</h2>
        </div>
        <div className="panel-body">
          <LineChart points={d.latency.map((p) => ({ ts: p.ts, v: p.latencyMs }))} label="Response time" unit="ms" />
        </div>
      </section>

      <section className="panel" aria-labelledby="inc-h">
        <div className="panel-head">
          <h2 id="inc-h">Incidents</h2>
        </div>
        {d.incidents.length === 0 ? (
          <Empty title="No incidents">This monitor has not gone down in the last 30 days.</Empty>
        ) : (
          <TableWrap label="Incident table">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Started</th>
                  <th scope="col">Duration</th>
                  <th scope="col">Cause</th>
                </tr>
              </thead>
              <tbody>
                {d.incidents.map((i) => (
                  <tr key={i.id}>
                    <td className="num nowrap"><LocalTime ts={i.startedAt} /></td>
                    <td className="num nowrap">
                      {i.resolvedAt ? duration((i.resolvedAt - i.startedAt) / 1000) : <StatusLabel s="down" label="Ongoing" />}
                    </td>
                    <td className="mono small break">{i.cause}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </section>

      {m.isPublic ? <BadgeSection id={m.id} name={m.name} /> : null}

      <MonitorDialog
        open={editing}
        onClose={() => setEditing(false)}
        onSaved={() => {
          setEditing(false);
          void refresh();
        }}
        editId={id}
        initial={{
          name: m.name,
          type: m.type as MonitorType,
          config: d.config,
          intervalSec: m.intervalSec,
          timeoutMs: d.timeoutMs,
          retries: m.retries,
          hostId: m.hostId,
          isPublic: m.isPublic,
          enabled: m.enabled,
          channelIds: d.channelIds,
        }}
        hosts={options.hosts}
        channels={options.channels}
        containers={options.containers}
      />
      <ConfirmDialog
        open={deleting}
        title="Delete monitor"
        body={<>Delete <strong>{m.name}</strong> and its 30-day history? This cannot be undone.</>}
        confirmLabel="Delete monitor"
        danger
        busy={busy === 'delete'}
        onClose={() => setDeleting(false)}
        onConfirm={async () => {
          setBusy('delete');
          await apiFetch(`/api/monitors/${id}`, { method: 'DELETE' }).catch(() => {});
          router.push('/monitors');
          router.refresh();
        }}
      />
    </div>
  );
}

/** Embeddable uptime / status badges for a public monitor (README, wiki, dashboard). */
function BadgeSection({ id, name }: { id: number; name: string }) {
  const hydrated = useHydrated();
  const [copied, setCopied] = useState<string | null>(null);
  const origin = hydrated ? window.location.origin : '';
  const styles = [
    { key: 'uptime', label: 'Uptime, 30 days', path: `/api/badge/${id}` },
    { key: 'status', label: 'Current status', path: `/api/badge/${id}?style=status` },
  ];
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(`${what} copied.`);
    } catch {
      setCopied('Copy failed: select the text manually.');
    }
  };
  return (
    <section className="panel" aria-labelledby="badge-h">
      <div className="panel-head">
        <h2 id="badge-h">Badges</h2>
      </div>
      <div className="panel-body stack">
        <p className="small muted">This monitor is public, so these images can be embedded anywhere. The RSS feed of public incidents is at <a href="/status/rss.xml">/status/rss.xml</a>.</p>
        {copied ? <Notice>{copied}</Notice> : null}
        {styles.map((b) => {
          const md = `![${name.replace(/[[\]]/g, '')}](${origin}${b.path})`;
          return (
            <div key={b.key} className="stack-sm">
              <span className="label">{b.label}</span>
              <div className="row-wrap">
                {/* eslint-disable-next-line @next/next/no-img-element -- a dynamic SVG from this server; next/image adds nothing */}
                <img src={b.path} alt={`${name} ${b.label.toLowerCase()} badge`} height={20} />
                <code className="xsmall break grow">{md}</code>
                <button type="button" className="btn btn-icon" aria-label={`Copy ${b.label.toLowerCase()} badge Markdown`} onClick={() => copy(md, 'Badge Markdown')}>
                  <IconCopy />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
