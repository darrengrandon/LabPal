'use client';
import Link from 'next/link';
import { memo, useEffect, useRef, useState } from 'react';
import type { FileEntry, HostView } from '@/lib/types';
import { ago, bytes, bytesStr, duration, pct, rate } from '@/lib/format';
import { Empty, Meter, Stat, StatusLabel } from '../ui';
import { IconClose, IconExternal, IconFolder, IconLayers } from '../icons';
import { LineChart } from '../charts';
import { hostStatusInfo } from '@/lib/host-status';
import { hostLine } from './HostBits';
import { apiFetch, useHydrated, useNow } from '../client';
import { energyCost, hostPower, money, POWER_DEFAULT, type PowerSettings } from '@/lib/power';

type Tab = 'metrics' | 'monitors' | 'files';

export const HostDrawer = memo(function HostDrawer({ host, open, onClose, onInspect, serverNow, power = POWER_DEFAULT }: { host: HostView | null; open: boolean; onClose: () => void; onInspect: (id: string) => void; serverNow?: number; power?: PowerSettings }) {
  const [tab, setTab] = useState<Tab>('metrics');
  const hydrated = useHydrated();
  const now = useNow(5000, serverNow);
  const st = host ? hostStatusInfo(host, now, { utc: !hydrated }) : null;
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) closeRef.current?.focus({ preventScroll: true });
  }, [open, host?.id]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const tabs: { id: Tab; label: string }[] = [
    { id: 'metrics', label: 'Metrics' },
    { id: 'monitors', label: `Monitors${host ? ` (${host.monitors.length})` : ''}` },
    { id: 'files', label: 'Files' },
  ];

  return (
    <aside className="drawer" data-open={open && !!host} aria-label={host ? `${host.name} details` : 'Device details'} aria-hidden={!open || !host} inert={!open || !host}>
      <div>
        <div className="panel-head" style={{ minHeight: 56 }}>
          <div className="stack-sm gap-1 min-0">
            <div className="row">
              <h2 className="truncate" style={{ fontSize: 'var(--fs-md)' }}>{host?.name ?? ''}</h2>
              {st ? <StatusLabel s={st.kind} label={st.badge} /> : null}
            </div>
            {st?.reason ? <span className="xsmall muted break">{st.reason}</span> : null}
            <span className="xsmall muted truncate">{host ? hostLine(host) : ''}</span>
          </div>
          <span className="spacer" />
          <button ref={closeRef} type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close details">
            <IconClose />
          </button>
        </div>
        {host ? (
          <div className="drawer-inspect">
            <button type="button" className="btn btn-primary" onClick={() => onInspect(host.id)}>
              <IconLayers />
              <span>
                Inspect <span className="sr-only">{host.name} </span>hardware
              </span>
            </button>
            <span className="xsmall muted">Board, parts, exploded and thermal views</span>
          </div>
        ) : null}
      </div>
      <div className="tabs" role="tablist" aria-label="Device sections" style={{ padding: '0 var(--s-2)' }}>
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" id={`dtab-${t.id}`} aria-controls={`dpanel-${t.id}`} aria-selected={tab === t.id} className="tab" onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="drawer-scroll" role="tabpanel" id={`dpanel-${tab}`} aria-labelledby={`dtab-${tab}`} tabIndex={0}>
        {host ? tab === 'metrics' ? <Metrics h={host} now={now} power={power} /> : tab === 'monitors' ? <Monitors h={host} /> : <Files h={host} /> : null}
      </div>
    </aside>
  );
});

function Metrics({ h, now, power }: { h: HostView; now: number; power: PowerSettings }) {
  const t = h.telemetry;
  if (!t) return <Empty title="No telemetry yet">This host has not reported. Agents push every 15 s.</Empty>;
  const mem = t.memTotal ? (t.memUsed / t.memTotal) * 100 : 0;
  const [mu, muu] = bytes(t.memUsed);
  const [rx, rxu] = rate(t.rx);
  const [tx, txu] = rate(t.tx);
  const draw = hostPower(h);
  const month = draw ? energyCost(draw.watts, power.pricePerKwh).month : null;
  return (
    <>
      <div className="stats">
        <Stat label="CPU" value={pct(t.cpu)} unit="%">
          <Meter value={t.cpu} label="CPU load" />
        </Stat>
        <Stat label="Memory" value={mu} unit={`${muu} / ${bytesStr(t.memTotal)}`}>
          <Meter value={mem} label="Memory used" />
        </Stat>
        <Stat
          label="Temp"
          value={t.temp !== null ? t.temp.toFixed(0) : <span className="muted xsmall" style={{ fontWeight: 400 }}>Unavailable on this host</span>}
          unit={t.temp !== null ? '°C' : undefined}
        />
        <Stat
          label="Load"
          value={t.load !== null ? t.load.toFixed(2) : <span className="muted xsmall" style={{ fontWeight: 400 }}>Unavailable on this host</span>}
        />
        <Stat label="Net in" value={rx} unit={rxu} />
        <Stat label="Net out" value={tx} unit={txu} />
        <Stat label="Uptime" value={duration(t.uptimeSec)} />
        {draw ? <Stat label="Power" value={Math.round(draw.watts)} unit={draw.source === 'measured' ? 'W' : 'W, estimated'} /> : null}
        {month !== null ? <Stat label="Cost" value={money(month, power.currency)} unit="/ month" /> : null}
        {h.source === 'agent' ? <Stat label="Witness RTT" value={h.witnessLatencyMs !== null ? Math.round(h.witnessLatencyMs) : '—'} unit="ms" /> : <Stat label="Link" value={t.linkUp ? 'Up' : 'Down'} />}
      </div>
      <section className="stack-sm" aria-label="CPU history">
        <span className="label">CPU, last 30 min</span>
        <LineChart points={h.history.map((p) => ({ ts: p.ts, v: p.cpu }))} label="CPU percent" unit="%" height={110} max={100} />
      </section>
      {t.disks.length ? (
        <section className="stack-sm" aria-label="Disks">
          <span className="label">Disks</span>
          {t.disks.map((d) => {
            const p = d.size ? (d.used / d.size) * 100 : 0;
            return (
              <div key={d.mount} className="stack-sm gap-1">
                <div className="row small">
                  <span className="mono truncate">{d.mount}</span>
                  <span className="spacer" />
                  <span className="num muted">{bytesStr(d.used)} / {bytesStr(d.size)}</span>
                </div>
                <Meter value={p} label={`${d.mount} used`} />
              </div>
            );
          })}
        </section>
      ) : null}
      <dl className="small dl-grid">
        <dt className="muted">Address</dt>
        <dd className="mono m-0">{h.ip || '—'}</dd>
        <dt className="muted">OS</dt>
        <dd className="break m-0">{h.os || '—'}</dd>
        <dt className="muted">Arch</dt>
        <dd className="mono m-0">{h.arch || '—'}</dd>
        <dt className="muted">Source</dt>
        <dd className="m-0">{h.snapshot ? 'One-shot snapshot' : h.singleSample ? 'Single telemetry sample' : h.source === 'local' ? 'This server' : h.source === 'agent' ? 'Agent push' : 'Demo'}</dd>
        <dt className="muted">Last seen</dt>
        <dd className="num m-0">{ago(h.lastSeen, now)}</dd>
        {h.rackU ? (
          <>
            <dt className="muted">Rack slot</dt>
            <dd className="num m-0">U{h.rackU}</dd>
          </>
        ) : null}
      </dl>
    </>
  );
}

function Monitors({ h }: { h: HostView }) {
  if (!h.monitors.length)
    return (
      <Empty title="No monitors linked" action={<Link className="btn" href="/monitors?new=1">Add monitor</Link>}>
        Link a monitor to this host when you create or edit it.
      </Empty>
    );
  return (
    <ul className="list panel">
      {h.monitors.map((m) => (
        <li key={m.id}>
          <Link className="list-row" href={`/monitors/${m.id}`}>
            <span className="truncate">{m.name}</span>
            <span className="spacer" />
            <StatusLabel s={m.status} />
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Files({ h }: { h: HostView }) {
  const [entries, setEntries] = useState<FileEntry[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!h.hub) return;
    apiFetch<{ entries: FileEntry[] }>('/api/files/list?path=')
      .then((r) => setEntries(r.entries))
      .catch((e: Error) => setErr(e.message));
  }, [h.hub]);
  return (
    <>
      {h.hub ? (
        <section className="stack-sm" aria-label="File hub">
          <span className="label">File hub on this host</span>
          {err ? <p className="error-text">{err}</p> : null}
          {entries === null && !err ? <span className="skel" style={{ height: 52 }} aria-hidden="true" /> : null}
          {entries && entries.length === 0 ? <p className="small muted">The storage root is empty.</p> : null}
          {entries && entries.length> 0 ? (
            <ul className="list panel">
              {entries.slice(0, 8).map((e) => (
                <li key={e.path}>
                  <Link className="list-row" href={`/files?path=${encodeURIComponent(e.type === 'dir' ? e.path : '')}`}>
                    <IconFolder />
                    <span className="truncate">{e.name}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
          <div>
            <Link className="btn" href="/files">
              <IconExternal />
              Open file hub
            </Link>
          </div>
        </section>
      ) : (
        <p className="small muted">The file hub runs on the LabPal server. This host reports its disks below.</p>
      )}
      {h.telemetry?.disks.length ? (
        <section className="stack-sm" aria-label="Disk usage">
          <span className="label">Disk usage</span>
          {h.telemetry.disks.map((d) => (
            <div key={d.mount} className="row small">
              <span className="mono truncate">{d.mount}</span>
              <span className="spacer" />
              <span className="num">{pct(d.size ? (d.used / d.size) * 100 : null, 0)}%</span>
              <span className="num muted">of {bytesStr(d.size)}</span>
            </div>
          ))}
        </section>
      ) : null}
    </>
  );
}
