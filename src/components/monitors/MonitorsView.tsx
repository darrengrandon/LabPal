'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import type { MonitorView } from '@/lib/types';
import { ms, pct } from '@/lib/format';
import { usePoll } from '../client';
import { Empty, Notice, Skeleton, StatusLabel, type StatusKind } from '../ui';
import { Sparkline } from '../charts';
import { IconPlus, IconSearch } from '../icons';
import { emptyMonitor, MonitorDialog } from './MonitorForm';
import { MaintenanceTab } from './MaintenanceTab';
import { AlertsTab } from './AlertsTab';

type Opt = { id: string | number; name: string };
export type MonitorsInit = { monitors: MonitorView[]; hosts: Opt[]; channels: Opt[]; containers: string[] };

export function monitorStatus(m: Pick<MonitorView, 'enabled' | 'status'>): StatusKind {
  return m.enabled ? m.status : 'paused';
}

function Uptime({ v }: { v: number | null }) {
  return <span className="num">{v === null ? '—' : `${pct(v, v >= 99.95 || v < 10 ? 0 : 2)}%`}</span>;
}

const TABS = [
  { id: 'monitors', label: 'Monitors' },
  { id: 'maintenance', label: 'Maintenance' },
  { id: 'alerts', label: 'Alerts' },
] as const;
type TabId = (typeof TABS)[number]['id'];

export function MonitorsView({ initial }: { initial: MonitorsInit }) {
  const router = useRouter();
  const sp = useSearchParams();
  const tab = (TABS.find((t) => t.id === sp.get('tab'))?.id ?? 'monitors') as TabId;
  const { data, error, loading, refresh } = usePoll<{ monitors: MonitorView[] }>('/api/monitors', 10_000, { monitors: initial.monitors });
  const monitors = useMemo(() => data?.monitors ?? [], [data]);
  const [creating, setCreating] = useState(sp.get('new') === '1');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | StatusKind>('all');

  const shown = monitors.filter((m) => (filter === 'all' || monitorStatus(m) === filter) && (!q || `${m.name} ${m.target}`.toLowerCase().includes(q.toLowerCase())));
  const counts = monitors.reduce<Record<string, number>>((acc, m) => ((acc[monitorStatus(m)] = (acc[monitorStatus(m)] ?? 0) + 1), acc), {});

  const goTab = (id: TabId) => router.replace(id === 'monitors' ? '/monitors' : `/monitors?tab=${id}`, { scroll: false });

  return (
    <div className="page">
      <div className="page-head">
        <div className="stack-sm" style={{ gap: 2 }}>
          <h1>Monitors</h1>
          <p className="sub">
            {monitors.length} checks
            {counts.down ? ` · ${counts.down} down` : ''}
            {counts.pending ? ` · ${counts.pending} pending` : ''}
          </p>
        </div>
        <span className="spacer" />
        {tab === 'monitors' ? (
          <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
            <IconPlus />
            New monitor
          </button>
        ) : null}
      </div>

      <div className="tabs" role="tablist" aria-label="Monitor sections">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" id={`mtab-${t.id}`} aria-controls={`mpanel-${t.id}`} aria-selected={tab === t.id} className="tab" onClick={() => goTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`mpanel-${tab}`} aria-labelledby={`mtab-${tab}`} className="stack">
        {tab === 'monitors' ? (
          <>
            {error ? <Notice tone="error">Could not refresh monitors: {error}</Notice> : null}
            <div className="row-wrap">
              <div className="row" style={{ flex: '1 1 220px', maxWidth: 360, position: 'relative' }}>
                <IconSearch style={{ position: 'absolute', left: 10, color: 'var(--text-muted)' }} width={16} height={16} />
                <label htmlFor="mon-q" className="sr-only">Search monitors</label>
                <input id="mon-q" className="input" placeholder="Search name or target" value={q} onChange={(e) => setQ(e.target.value)} style={{ paddingLeft: 32 }} />
              </div>
              <label htmlFor="mon-filter" className="sr-only">Filter by status</label>
              <select id="mon-filter" className="select" style={{ width: 'auto' }} value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
                <option value="all">All statuses</option>
                <option value="up">Up</option>
                <option value="pending">Pending</option>
                <option value="down">Down</option>
                <option value="maintenance">Maintenance</option>
                <option value="paused">Paused</option>
              </select>
            </div>
            <section className="panel" aria-label="Monitor list">
              {loading && !monitors.length ? (
                <div className="panel-body">
                  <Skeleton rows={5} />
                </div>
              ) : monitors.length === 0 ? (
                <Empty
                  title="No monitors yet"
                  action={
                    <button type="button" className="btn" onClick={() => setCreating(true)}>
                      <IconPlus />
                      Create the first monitor
                    </button>
                  }
                >
                  Check websites, ports, hosts, DNS records and containers. Results are kept for 30 days.
                </Empty>
              ) : shown.length === 0 ? (
                <Empty title="Nothing matches" action={<button type="button" className="btn" onClick={() => { setQ(''); setFilter('all'); }}>Clear filters</button>}>
                  No monitor matches the current search or status filter.
                </Empty>
              ) : (
                <ul className="list">
                  <li className="mon-row mon-head" aria-hidden="true">
                    <span>Status</span>
                    <span>Monitor</span>
                    <span>Response</span>
                    <span className="r">Latency</span>
                    <span className="r">24 h</span>
                    <span className="r">7 d</span>
                    <span className="r">30 d</span>
                  </li>
                  {shown.map((m) => (
                    <li key={m.id}>
                      <Link className="mon-row" href={`/monitors/${m.id}`}>
                        <span className="c-status">
                          <StatusLabel s={monitorStatus(m)} />
                        </span>
                        <span className="c-name stack-sm" style={{ gap: 0, minWidth: 0 }}>
                          <span className="truncate" style={{ fontWeight: 500 }}>{m.name}</span>
                          <span className="xsmall muted mono truncate">
                            {m.type.toUpperCase()} · {m.target}
                          </span>
                        </span>
                        <span className="c-wide">
                          <Sparkline values={m.spark} label={`${m.name} response time`} />
                        </span>
                        <span className="c-wide r num">{ms(m.lastLatencyMs)}<span className="muted"> ms</span></span>
                        <span className="c-wide r"><Uptime v={m.uptime.d1} /></span>
                        <span className="c-wide r"><Uptime v={m.uptime.d7} /></span>
                        <span className="c-wide r"><Uptime v={m.uptime.d30} /></span>
                        <span className="c-meta row xsmall muted" style={{ gap: 'var(--s-3)', flexWrap: 'wrap' }}>
                          <span className="num">{ms(m.lastLatencyMs)} ms</span>
                          <span className="num">24 h <Uptime v={m.uptime.d1} /></span>
                          <span className="num">30 d <Uptime v={m.uptime.d30} /></span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        ) : tab === 'maintenance' ? (
          <MaintenanceTab monitors={monitors} />
        ) : (
          <AlertsTab />
        )}
      </div>

      <MonitorDialog
        open={creating}
        onClose={() => setCreating(false)}
        onSaved={(id) => {
          setCreating(false);
          void refresh();
          router.push(`/monitors/${id}`);
        }}
        initial={emptyMonitor()}
        hosts={initial.hosts}
        channels={initial.channels}
        containers={initial.containers}
      />
    </div>
  );
}
