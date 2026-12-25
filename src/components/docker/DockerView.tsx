'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { memo, startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ContainerView } from '@/lib/types';
import { bytesStr, pct } from '@/lib/format';
import { containerStatus } from '@/lib/container-status';
import { apiFetch, usePoll } from '../client';
import { ConfirmDialog, Dialog, Empty, Notice, Skeleton, StatusLabel, TableWrap } from '../ui';
import { IconBroom, IconList, IconPlay, IconRefresh, IconStop } from '../icons';

type Data = { available: boolean; kind: 'docker' | 'demo'; actions: boolean; containers: ContainerView[]; error?: string };

const CONTAINER_PAGE_SIZE = 100;
const LOG_LINE_PX = 19.2;
const LOG_WINDOW_THRESHOLD = 120;
const LOG_OVERSCAN = 20;

const ContainerRow = memo(function ContainerRow({
  c,
  actionsOff,
  busy,
  onLogs,
  onConfirm,
  onStart,
}: {
  c: ContainerView;
  actionsOff: boolean;
  busy: boolean;
  onLogs: (c: ContainerView) => void;
  onConfirm: (c: ContainerView, action: 'stop' | 'restart') => void;
  onStart: (c: ContainerView) => void;
}) {
  const st = containerStatus(c);
  const isRunning = c.state === 'running';
  return (
    <tr className="cv-row">
      <td className="c-name">
        <div className="stack-sm gap-0">
          <span className="truncate w-medium">{c.name}</span>
          <span className="xsmall muted mono truncate">{c.image}</span>
        </div>
      </td>
      <td>
        <div className="stack-sm gap-0">
          <StatusLabel s={st.s} label={st.label} />
          <span className="xsmall muted truncate" style={{ maxWidth: 200 }}>{c.status}</span>
        </div>
      </td>
      <td className="r num" data-label="CPU">{c.cpu !== null ? `${pct(c.cpu)}%` : '—'}</td>
      <td className="r num nowrap" data-label="Memory">{c.memUsed !== null ? bytesStr(c.memUsed) : '—'}</td>
      <td className="mono xsmall cell-full" data-label="Ports">{c.ports.length ? c.ports.join(', ') : <span className="muted">—</span>}</td>
      <td className="r cell-end">
        <div className="row justify-end gap-1">
          <button type="button" className="btn btn-ghost btn-icon" aria-label={`Logs for ${c.name}`} title="Logs" onClick={() => onLogs(c)}>
            <IconList />
          </button>
          {isRunning ? (
            <>
              <button type="button" className="btn btn-ghost btn-icon" aria-label={`Restart ${c.name}`} title="Restart" disabled={actionsOff || busy} onClick={() => onConfirm(c, 'restart')}>
                <IconRefresh />
              </button>
              <button type="button" className="btn btn-ghost btn-icon" aria-label={`Stop ${c.name}`} title="Stop" disabled={actionsOff || busy} onClick={() => onConfirm(c, 'stop')}>
                <IconStop />
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-ghost btn-icon" aria-label={`Start ${c.name}`} title="Start" disabled={actionsOff || busy} onClick={() => onStart(c)}>
              <IconPlay />
            </button>
          )}
        </div>
      </td>
    </tr>
  );
});

export function DockerView() {
  const { data, error, loading, refresh } = usePoll<Data>('/api/docker', 5000);
  const [logsFor, setLogsFor] = useState<ContainerView | null>(null);
  const [confirm, setConfirm] = useState<{ c: ContainerView | null; action: 'stop' | 'restart' | 'prune' } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const [filter, setFilter] = useState<'all' | 'running' | 'stopped'>('all');
  const [visibleLimit, setVisibleLimit] = useState(CONTAINER_PAGE_SIZE);

  const containers = useMemo(() => data?.containers ?? [], [data]);

  // Deep link from the command palette: /docker?logs=<id or name> opens that container's logs.
  const router = useRouter();
  const logsParam = useSearchParams().get('logs');
  const [handledLogs, setHandledLogs] = useState<string | null>(null);
  if (!logsParam && handledLogs) setHandledLogs(null);
  if (logsParam && logsParam !== handledLogs && data) {
    setHandledLogs(logsParam);
    const target = containers.find((c) => c.id === logsParam || c.name === logsParam);
    if (target) setLogsFor(target);
    else setMsg({ tone: 'error', text: `No container named ${logsParam}.` });
  }
  const closeLogs = () => {
    setLogsFor(null);
    if (logsParam) router.replace('/docker', { scroll: false });
  };
  const shown = useMemo(
    () => containers.filter((c) => filter === 'all' || (filter === 'running' ? c.state === 'running' : c.state !== 'running')),
    [containers, filter],
  );
  const running = useMemo(() => containers.filter((c) => c.state === 'running').length, [containers]);
  const visibleContainers = useMemo(() => (shown.length > visibleLimit ? shown.slice(0, visibleLimit) : shown), [shown, visibleLimit]);

  const run = useCallback(
    async (c: ContainerView | null, action: 'start' | 'stop' | 'restart' | 'prune') => {
      setBusy(c ? `${c.id}:${action}` : action);
      setMsg(null);
      try {
        if (action === 'prune') {
          const r = await apiFetch<{ deleted: number; reclaimed: number }>('/api/docker/prune', { method: 'POST' });
          setMsg({ tone: 'info', text: `Removed ${r.deleted} stopped ${r.deleted === 1 ? 'container' : 'containers'}, ${bytesStr(r.reclaimed)} reclaimed.` });
        } else if (c) {
          await apiFetch(`/api/docker/${encodeURIComponent(c.id)}/action`, { method: 'POST', json: { action } });
          setMsg({ tone: 'info', text: `${c.name}: ${action} sent.` });
        }
        await refresh();
      } catch (e) {
        setMsg({ tone: 'error', text: (e as Error).message });
      } finally {
        setBusy(null);
        setConfirm(null);
      }
    },
    [refresh],
  );

  const onConfirmRow = useCallback((c: ContainerView, action: 'stop' | 'restart') => setConfirm({ c, action }), []);
  const onStartRow = useCallback((c: ContainerView) => void run(c, 'start'), [run]);
  const actionsOff = data && !data.actions;

  return (
    <div className="page">
      <div className="page-head">
        <div className="stack-sm gap-1">
          <h1>Docker</h1>
          <p className="sub">{data?.available ? `${running} running · ${containers.length} total${data.kind === 'demo' ? ' · simulated' : ''}` : 'Containers on this host'}</p>
        </div>
        <span className="spacer" />
        {data?.available ? (
          <div className="row-wrap">
            <label htmlFor="dk-filter" className="sr-only">Filter containers</label>
            <select
              id="dk-filter"
              className="select w-auto"
              value={filter}
              onChange={(e) => {
                const next = e.target.value as typeof filter;
                startTransition(() => {
                  setFilter(next);
                  setVisibleLimit(CONTAINER_PAGE_SIZE);
                });
              }}
            >
              <option value="all">All containers</option>
              <option value="running">Running</option>
              <option value="stopped">Stopped</option>
            </select>
            <button type="button" className="btn" disabled={!!actionsOff || busy !== null} onClick={() => setConfirm({ c: null, action: 'prune' })}>
              <IconBroom />
              Prune stopped
            </button>
          </div>
        ) : null}
      </div>

      {error ? <Notice tone="error">Could not reach the LabPal API: {error}</Notice> : null}
      {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
      {actionsOff && data?.available ? (
        <Notice>
          Start, stop, restart and prune are off. Turn them on in <Link href="/settings">Settings</Link>. The Docker socket grants root on this host.
        </Notice>
      ) : null}

      <section className="panel" aria-label="Containers">
        {loading ? (
          <div className="panel-body"><Skeleton rows={6} /></div>
        ) : !data?.available ? (
          <Empty title="Docker is not reachable">
            LabPal looks for <code>/var/run/docker.sock</code>. Mount it into the container (read-only is enough for viewing){data?.error ? `. Error: ${data.error}` : '.'}
          </Empty>
        ) : containers.length === 0 ? (
          <Empty title="No containers">Docker is running but has no containers.</Empty>
        ) : shown.length === 0 ? (
          <Empty title="Nothing matches" action={<button type="button" className="btn" onClick={() => setFilter('all')}>Show all</button>}>No container matches this filter.</Empty>
        ) : (
          <TableWrap label="Container table">
            <table className="table table-stack">
              <thead>
                <tr>
                  <th scope="col">Container</th>
                  <th scope="col">Status</th>
                  <th scope="col" className="r">CPU</th>
                  <th scope="col" className="r">Memory</th>
                  <th scope="col">Ports</th>
                  <th scope="col" className="r"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {visibleContainers.map((c) => (
                  <ContainerRow
                    key={c.id}
                    c={c}
                    actionsOff={!!actionsOff}
                    busy={busy !== null}
                    onLogs={setLogsFor}
                    onConfirm={onConfirmRow}
                    onStart={onStartRow}
                  />
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
        {shown.length > visibleLimit ? (
          <div className="panel-foot">
            <span className="xsmall muted">
              <span className="num">{visibleLimit}</span> of <span className="num">{shown.length}</span> containers shown
            </span>
            <button type="button" className="btn" onClick={() => setVisibleLimit((n) => n + CONTAINER_PAGE_SIZE)}>
              Show more containers
            </button>
          </div>
        ) : null}
      </section>

      <LogsDialog key={logsFor?.id ?? 'none'} c={logsFor} onClose={closeLogs} />
      <ConfirmDialog
        open={!!confirm}
        title={confirm?.action === 'prune' ? 'Prune stopped containers' : `${confirm?.action === 'stop' ? 'Stop' : 'Restart'} ${confirm?.c?.name ?? ''}`}
        body={confirm?.action === 'prune' ? 'Remove every stopped container. Images and volumes are kept.' : `Send ${confirm?.action} to ${confirm?.c?.name}. Services in it will be briefly unavailable.`}
        confirmLabel={confirm?.action === 'prune' ? 'Prune' : confirm?.action === 'stop' ? 'Stop' : 'Restart'}
        danger={confirm?.action !== 'restart'}
        busy={busy !== null}
        onClose={() => setConfirm(null)}
        onConfirm={() => confirm && run(confirm.c, confirm.action)}
      />
    </div>
  );
}

function LogsDialog({ c, onClose }: { c: ContainerView | null; onClose: () => void }) {
  const [lines, setLines] = useState<{ line: string; s: 'out' | 'err' }[]>([]);
  const [state, setState] = useState<'connecting' | 'live' | 'ended' | 'error'>('connecting');
  const [follow, setFollow] = useState(true);
  const [scrollTop, setScrollTop] = useState(0);
  const ref = useRef<HTMLPreElement>(null);
  const pendingRef = useRef<{ line: string; s: 'out' | 'err' }[]>([]);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (!c) return;
    const flush = () => {
      rafRef.current = null;
      if (document.visibilityState === 'hidden' || !pendingRef.current.length) return;
      const batch = pendingRef.current.splice(0, pendingRef.current.length);
      setLines((cur) => {
        const next = cur.length + batch.length > 2000 ? [...cur.slice(-1500), ...batch] : [...cur, ...batch];
        return next;
      });
    };
    const schedule = () => {
      if (rafRef.current !== null || document.visibilityState === 'hidden') return;
      rafRef.current = requestAnimationFrame(flush);
    };
    const onVis = () => {
      if (document.visibilityState === 'visible' && pendingRef.current.length) schedule();
    };
    const es = new EventSource(`/api/docker/${encodeURIComponent(c.id)}/logs?tail=200`);
    es.addEventListener('line', (e) => {
      setState((prev) => (prev === 'live' ? prev : 'live'));
      const d = JSON.parse((e as MessageEvent).data) as { line: string; s: 'out' | 'err' };
      pendingRef.current.push(d);
      schedule();
    });
    es.addEventListener('end', () => {
      flush();
      setState('ended');
      es.close();
    });
    es.addEventListener('error', () => {
      flush();
      setState((s) => (s === 'ended' ? s : 'error'));
      es.close();
    });
    document.addEventListener('visibilitychange', onVis);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      document.removeEventListener('visibilitychange', onVis);
      es.close();
    };
  }, [c]);

  useEffect(() => {
    if (follow && ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [lines, follow]);

  const virtual = lines.length > LOG_WINDOW_THRESHOLD;
  const viewLines = 24;
  const start = virtual ? Math.max(0, Math.floor(scrollTop / LOG_LINE_PX) - LOG_OVERSCAN) : 0;
  const end = virtual ? Math.min(lines.length, start + viewLines + LOG_OVERSCAN * 2) : lines.length;
  const padTop = virtual ? start * LOG_LINE_PX : 0;
  const padBottom = virtual ? Math.max(0, (lines.length - end) * LOG_LINE_PX) : 0;

  return (
    <Dialog open={!!c} onClose={onClose} title={`Logs · ${c?.name ?? ''}`} wide>
      <div className="row-wrap">
        <span className="status" data-s={state === 'live' ? 'up' : state === 'error' ? 'down' : 'unknown'} role="status">
          {state === 'live' ? 'Live' : state === 'connecting' ? 'Connecting…' : state === 'ended' ? 'Stream ended' : 'Disconnected'}
        </span>
        <span className="spacer" />
        <label className="check">
          <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} />
          Follow output
        </label>
      </div>
      <pre
        ref={ref}
        className="log-view"
        style={{ margin: '0 calc(-1 * var(--s-4))', borderBottom: 'var(--hair)' }}
        tabIndex={0}
        aria-label="Container log output"
        aria-live="off"
        onScroll={(e) => {
          if (virtual) setScrollTop(e.currentTarget.scrollTop);
        }}
      >
        {lines.length === 0 && state !== 'connecting' ? <span className="muted">No log output.</span> : null}
        {padTop > 0 ? <span style={{ display: 'block', height: padTop }} aria-hidden="true" /> : null}
        {lines.slice(start, end).map((l, idx) => (
          <span key={start + idx} style={l.s === 'err' ? { color: 'var(--degraded)' } : undefined}>
            {l.line}
            {'\n'}
          </span>
        ))}
        {padBottom > 0 ? <span style={{ display: 'block', height: padBottom }} aria-hidden="true" /> : null}
      </pre>
    </Dialog>
  );
}
