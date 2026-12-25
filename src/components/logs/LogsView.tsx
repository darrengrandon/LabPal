'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { memo, startTransition, useCallback, useState } from 'react';
import { dateTime, duration } from '@/lib/format';
import { apiFetch, useHydrated } from '../client';
import { LocalTime } from '../LocalTime';
import { usePaged } from './usePaged';
import { Empty, Notice, Skeleton, StatusLabel, TableWrap } from '../ui';

type Ev = { id: number; ts: number; level: 'info' | 'warn' | 'error'; source: string; message: string };
type Inc = { id: number; monitorId: number; monitorName: string; startedAt: number; resolvedAt: number | null; cause: string; note: string };
type Sent = { id: number; ts: number; kind: 'down' | 'up' | 'reminder' | 'test'; monitorId: number | null; monitorName: string; channelName: string; channelType: string; outcome: 'sent' | 'failed' | 'simulated' | 'suppressed'; httpStatus: number | null; error: string | null; durationMs: number | null };
type Tab = 'events' | 'incidents' | 'notifications';
const TABS: { id: Tab; label: string }[] = [
  { id: 'events', label: 'Events' },
  { id: 'incidents', label: 'Incidents' },
  { id: 'notifications', label: 'Notifications' },
];
const KIND: Record<Sent['kind'], string> = { down: 'Down', up: 'Up', reminder: 'Reminder', test: 'Test' };
/** Outcome as status icon + text: delivered reads as up, failed as down, the rest neutral. */
const OUTCOME: Record<Sent['outcome'], { s: 'up' | 'down' | 'maintenance' | 'degraded'; label: string }> = {
  sent: { s: 'up', label: 'Sent' },
  failed: { s: 'down', label: 'Failed' },
  simulated: { s: 'maintenance', label: 'Simulated' },
  suppressed: { s: 'degraded', label: 'Quiet hours' },
};

const SOURCES = ['monitor', 'alert', 'docker', 'files', 'auth', 'agent', 'system'] as const;

const pickEvents = (d: { events: Ev[]; next: string | null }) => d.events;
const keyEvent = (e: Ev) => ({ ts: e.ts, id: e.id });
const pickIncidents = (d: { incidents: Inc[]; next: string | null }) => d.incidents;
const keyIncident = (i: Inc) => ({ ts: i.startedAt, id: i.id });
const pickNotifications = (d: { notifications: Sent[]; next: string | null }) => d.notifications;
const keyNotification = (n: Sent) => ({ ts: n.ts, id: n.id });

const EventRow = memo(function EventRow({ e }: { e: Ev }) {
  return (
    <tr className="cv-row-sm">
      <td className="num xsmall nowrap"><LocalTime ts={e.ts} /></td>
      <td><span className="lvl" data-l={e.level}>{e.level === 'warn' ? 'Warning' : e.level === 'error' ? 'Error' : 'Info'}</span></td>
      <td className="xsmall muted cell-full">{e.source}</td>
      <td className="small break c-wide-text cell-full">{e.message}</td>
    </tr>
  );
});

const NotificationRow = memo(function NotificationRow({ n }: { n: Sent }) {
  return (
    <tr className="cv-row-sm">
      <td className="num xsmall nowrap"><LocalTime ts={n.ts} /></td>
      <td className="xsmall cell-full" data-label="Alert">{KIND[n.kind]}</td>
      <td className="cell-full" data-label="Monitor">{n.monitorId ? <Link href={`/monitors/${n.monitorId}`}>{n.monitorName}</Link> : <span className="muted">{n.monitorName}</span>}</td>
      <td className="small cell-full" data-label="Channel">{n.channelName} <span className="xsmall muted">{n.channelType}</span></td>
      <td className="cell-full" data-label="Result"><StatusLabel s={OUTCOME[n.outcome].s} label={OUTCOME[n.outcome].label} /></td>
      <td className="mono xsmall break c-wide-text cell-full" data-label="Response">
        {n.httpStatus !== null ? `HTTP ${n.httpStatus}` : ''}
        {n.error && n.error !== `HTTP ${n.httpStatus}` ? `${n.httpStatus !== null ? ' · ' : ''}${n.error}` : ''}
        {n.durationMs ? <span className="muted"> · {n.durationMs} ms</span> : null}
        {n.httpStatus === null && !n.error ? <span className="muted">{n.outcome === 'simulated' ? 'Demo mode, nothing sent' : n.outcome === 'suppressed' ? 'Held during quiet hours' : '—'}</span> : null}
      </td>
    </tr>
  );
});

const IncidentRow = memo(function IncidentRow({ i, onNoteSaved }: { i: Inc; onNoteSaved: (id: number, note: string) => Promise<void> }) {
  return (
    <tr className="cv-row-sm">
      <td><Link href={`/monitors/${i.monitorId}`}>{i.monitorName}</Link></td>
      <td className="num xsmall nowrap"><LocalTime ts={i.startedAt} /></td>
      <td className="num xsmall nowrap cell-full" data-label="Duration">{i.resolvedAt ? duration((i.resolvedAt - i.startedAt) / 1000) : <StatusLabel s="down" label="Ongoing" />}</td>
      <td className="mono xsmall break c-wide-text cell-full">{i.cause}</td>
      <td className="cell-full" data-label="Public note">
        <NoteCell inc={i} onSaved={(note) => onNoteSaved(i.id, note)} />
      </td>
    </tr>
  );
});

export function LogsView({
  initialEvents,
  initialIncidents,
  initialNotifications,
}: {
  initialEvents?: { events: Ev[]; next: string | null };
  initialIncidents?: { incidents: Inc[]; next: string | null };
  initialNotifications?: { notifications: Sent[]; next: string | null };
} = {}) {
  const router = useRouter();
  const q = useSearchParams().get('tab');
  const tab: Tab = q === 'incidents' || q === 'notifications' ? q : 'events';
  const setTab = (t: Tab) => startTransition(() => router.replace(t === 'events' ? '/logs' : `/logs?tab=${t}`, { scroll: false }));
  const [outcome, setOutcome] = useState('');
  const [source, setSource] = useState('');
  const [level, setLevel] = useState('');
  const qs = new URLSearchParams({ ...(source ? { source } : {}), ...(level ? { level } : {}) }).toString();
  const ev = usePaged<Ev, { events: Ev[]; next: string | null }>(
    tab === 'events' ? `/api/events${qs ? `?${qs}` : ''}` : null,
    pickEvents,
    keyEvent,
    10_000,
    !qs ? initialEvents : undefined,
  );
  const inc = usePaged<Inc, { incidents: Inc[]; next: string | null }>(
    tab === 'incidents' ? '/api/incidents' : null,
    pickIncidents,
    keyIncident,
    15_000,
    initialIncidents,
  );
  const sent = usePaged<Sent, { notifications: Sent[]; next: string | null }>(
    tab === 'notifications' ? `/api/notifications${outcome ? `?outcome=${outcome}` : ''}` : null,
    pickNotifications,
    keyNotification,
    15_000,
    !outcome ? initialNotifications : undefined,
  );
  const onNoteSaved = useCallback(
    async (id: number, note: string) => {
      inc.patch(id, (r) => ({ ...r, note }));
      await inc.refresh();
    },
    [inc],
  );

  return (
    <div className="page">
      <div className="page-head">
        <h1>Logs</h1>
      </div>
      <div className="tabs" role="tablist" aria-label="Log type">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" id={`ltab-${t.id}`} aria-controls={`lpanel-${t.id}`} aria-selected={tab === t.id} className="tab" onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`lpanel-${tab}`} aria-labelledby={`ltab-${tab}`} className="stack">
        {tab === 'events' ? (
          <>
            <div className="row-wrap">
              <label htmlFor="lg-source" className="sr-only">Source</label>
              <select id="lg-source" className="select w-auto" value={source} onChange={(e) => { const v = e.target.value; startTransition(() => setSource(v)); }}>
                <option value="">All sources</option>
                {SOURCES.map((s) => (
                  <option key={s} value={s}>{s[0]!.toUpperCase() + s.slice(1)}</option>
                ))}
              </select>
              <label htmlFor="lg-level" className="sr-only">Level</label>
              <select id="lg-level" className="select w-auto" value={level} onChange={(e) => { const v = e.target.value; startTransition(() => setLevel(v)); }}>
                <option value="">All levels</option>
                <option value="info">Info</option>
                <option value="warn">Warning</option>
                <option value="error">Error</option>
              </select>
            </div>
            {ev.error ? <Notice tone="error">{ev.error}</Notice> : null}
            <section className="panel" aria-label="Events">
              {ev.loading && !ev.loaded ? (
                <div className="panel-body"><Skeleton rows={8} /></div>
              ) : !ev.rows.length ? (
                <Empty title="No events">{source || level ? 'Nothing matches these filters.' : 'Checks, alerts, Docker actions, file changes and sign-ins are logged here.'}</Empty>
              ) : (
                <TableWrap label="Event table">
                  <table className="table table-stack">
                    <thead>
                      <tr>
                        <th scope="col">Time</th>
                        <th scope="col">Level</th>
                        <th scope="col">Source</th>
                        <th scope="col">Message</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ev.rows.map((e) => (
                        <EventRow key={e.id} e={e} />
                      ))}
                    </tbody>
                  </table>
                </TableWrap>
              )}
              {ev.rows.length ? <PageFoot what="events" shown={ev.rows.length} more={!!ev.next} loading={ev.loadingOlder} error={ev.olderError} onMore={ev.loadOlder} /> : null}
            </section>
          </>
        ) : tab === 'notifications' ? (
          <>
            <div className="row-wrap">
              <label htmlFor="lg-outcome" className="sr-only">Outcome</label>
              <select id="lg-outcome" className="select w-auto" value={outcome} onChange={(e) => { const v = e.target.value; startTransition(() => setOutcome(v)); }}>
                <option value="">All outcomes</option>
                {(Object.keys(OUTCOME) as Sent['outcome'][]).map((o) => (
                  <option key={o} value={o}>{OUTCOME[o].label}</option>
                ))}
              </select>
            </div>
            {sent.error ? <Notice tone="error">{sent.error}</Notice> : null}
            <section className="panel" aria-label="Notifications">
              {sent.loading && !sent.loaded ? (
                <div className="panel-body"><Skeleton rows={6} /></div>
              ) : !sent.rows.length ? (
                <Empty title="No notifications">{outcome ? 'Nothing matches this filter.' : 'Every alert a monitor sends, and every Test alert, is recorded here with its result.'}</Empty>
              ) : (
                <TableWrap label="Notification table">
                  <table className="table table-stack">
                    <thead>
                      <tr>
                        <th scope="col">Time</th>
                        <th scope="col">Alert</th>
                        <th scope="col">Monitor</th>
                        <th scope="col">Channel</th>
                        <th scope="col">Result</th>
                        <th scope="col">Response</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sent.rows.map((n) => (
                        <NotificationRow key={n.id} n={n} />
                      ))}
                    </tbody>
                  </table>
                </TableWrap>
              )}
              {sent.rows.length ? <PageFoot what="notifications" shown={sent.rows.length} more={!!sent.next} loading={sent.loadingOlder} error={sent.olderError} onMore={sent.loadOlder} /> : null}
            </section>
          </>
        ) : (
          <>
            {inc.error ? <Notice tone="error">{inc.error}</Notice> : null}
            <section className="panel" aria-label="Incidents">
              {inc.loading && !inc.loaded ? (
                <div className="panel-body"><Skeleton rows={6} /></div>
              ) : !inc.rows.length ? (
                <Empty title="No incidents">A monitor that fails past its retry threshold opens an incident here.</Empty>
              ) : (
                <TableWrap label="Incident table">
                  <table className="table table-stack">
                    <thead>
                      <tr>
                        <th scope="col">Monitor</th>
                        <th scope="col">Started</th>
                        <th scope="col">Duration</th>
                        <th scope="col">Cause</th>
                        <th scope="col">Public note</th>
                      </tr>
                    </thead>
                    <tbody>
                      {inc.rows.map((i) => (
                        <IncidentRow key={i.id} i={i} onNoteSaved={onNoteSaved} />
                      ))}
                    </tbody>
                  </table>
                </TableWrap>
              )}
              {inc.rows.length ? <PageFoot what="incidents" shown={inc.rows.length} more={!!inc.next} loading={inc.loadingOlder} error={inc.olderError} onMore={inc.loadOlder} /> : null}
            </section>
          </>
        )}
      </div>
    </div>
  );
}

/** The note shown on /status for this incident; edited in place. */
function PageFoot({ what, shown, more, loading, error, onMore }: { what: string; shown: number; more: boolean; loading: boolean; error: string | null; onMore: () => void }) {
  return (
    <div className="panel-foot">
      <span className="xsmall muted" aria-live="polite">
        <span className="num">{shown.toLocaleString('en-US')}</span> {what} shown{more ? '' : `, no older ${what}`}
      </span>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {more ? (
        <button type="button" className="btn" onClick={onMore} disabled={loading} aria-busy={loading}>
          {loading ? 'Loading' : `Show older ${what}`}
        </button>
      ) : null}
    </div>
  );
}

function NoteCell({ inc, onSaved }: { inc: Inc; onSaved: (note: string) => Promise<void> }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hydrated = useHydrated();
  const id = `note-${inc.id}`;
  const what = hydrated ? `${inc.monitorName} incident, ${dateTime(inc.startedAt)}` : `${inc.monitorName} incident`;
  if (draft === null)
    return (
      <div className="stack-sm gap-1">
        {inc.note ? <span className="small pre-line">{inc.note}</span> : <span className="xsmall muted">None</span>}
        <div>
          <button type="button" className="btn btn-ghost" aria-label={`${inc.note ? 'Edit note' : 'Add note'}: ${what}`} onClick={() => setDraft(inc.note)}>
            {inc.note ? 'Edit note' : 'Add note'}
          </button>
        </div>
      </div>
    );
  return (
    <form
      className="stack-sm"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          await apiFetch(`/api/incidents/${inc.id}`, { method: 'PATCH', json: { note: draft } });
          setDraft(null);
          setError(null);
          await onSaved(draft.trim());
        } catch (err) {
          setError((err as Error).message);
        }
      }}
    >
      <label className="label" htmlFor={id}>
        Public note
      </label>
      <textarea id={id} className="input" rows={3} maxLength={1000} value={draft} onChange={(e) => setDraft(e.target.value)} aria-describedby={`${id}-hint`} />
      <span id={`${id}-hint`} className="hint">
        Shown on the public status page and in its feed. Leave empty to remove.
      </span>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <div className="row-wrap">
        <button type="submit" className="btn btn-primary">
          Save note
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => setDraft(null)}>
          Cancel
        </button>
      </div>
    </form>
  );
}
