'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { dateTime, duration } from '@/lib/format';
import { apiFetch, usePoll } from '../client';
import { Empty, Notice, Skeleton, StatusLabel, TableWrap } from '../ui';

type Ev = { id: number; ts: number; level: 'info' | 'warn' | 'error'; source: string; message: string };
type Inc = { id: number; monitorId: number; monitorName: string; startedAt: number; resolvedAt: number | null; cause: string; note: string };

const SOURCES = ['monitor', 'alert', 'docker', 'files', 'auth', 'agent', 'system'] as const;

export function LogsView() {
  const router = useRouter();
  const tab = useSearchParams().get('tab') === 'incidents' ? 'incidents' : 'events';
  const setTab = (t: 'events' | 'incidents') => router.replace(t === 'incidents' ? '/logs?tab=incidents' : '/logs', { scroll: false });
  const [source, setSource] = useState('');
  const [level, setLevel] = useState('');
  const qs = new URLSearchParams({ ...(source ? { source } : {}), ...(level ? { level } : {}) }).toString();
  const ev = usePoll<{ events: Ev[] }>(tab === 'events' ? `/api/events${qs ? `?${qs}` : ''}` : null, 10_000);
  const inc = usePoll<{ incidents: Inc[] }>(tab === 'incidents' ? '/api/incidents' : null, 15_000);

  return (
    <div className="page">
      <div className="page-head">
        <h1>Logs</h1>
      </div>
      <div className="tabs" role="tablist" aria-label="Log type">
        {(['events', 'incidents'] as const).map((t) => (
          <button key={t} type="button" role="tab" id={`ltab-${t}`} aria-controls={`lpanel-${t}`} aria-selected={tab === t} className="tab" onClick={() => setTab(t)}>
            {t === 'events' ? 'Events' : 'Incidents'}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`lpanel-${tab}`} aria-labelledby={`ltab-${tab}`} className="stack">
        {tab === 'events' ? (
          <>
            <div className="row-wrap">
              <label htmlFor="lg-source" className="sr-only">Source</label>
              <select id="lg-source" className="select w-auto" value={source} onChange={(e) => setSource(e.target.value)}>
                <option value="">All sources</option>
                {SOURCES.map((s) => (
                  <option key={s} value={s}>{s[0]!.toUpperCase() + s.slice(1)}</option>
                ))}
              </select>
              <label htmlFor="lg-level" className="sr-only">Level</label>
              <select id="lg-level" className="select w-auto" value={level} onChange={(e) => setLevel(e.target.value)}>
                <option value="">All levels</option>
                <option value="info">Info</option>
                <option value="warn">Warning</option>
                <option value="error">Error</option>
              </select>
            </div>
            {ev.error ? <Notice tone="error">{ev.error}</Notice> : null}
            <section className="panel" aria-label="Events">
              {ev.loading && !ev.data ? (
                <div className="panel-body"><Skeleton rows={8} /></div>
              ) : !ev.data?.events.length ? (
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
                      {ev.data.events.map((e) => (
                        <tr key={e.id}>
                          <td className="num xsmall nowrap">{dateTime(e.ts)}</td>
                          <td><span className="lvl" data-l={e.level}>{e.level === 'warn' ? 'Warning' : e.level === 'error' ? 'Error' : 'Info'}</span></td>
                          <td className="xsmall muted cell-full">{e.source}</td>
                          <td className="small break c-wide-text cell-full">{e.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableWrap>
              )}
            </section>
          </>
        ) : (
          <>
            {inc.error ? <Notice tone="error">{inc.error}</Notice> : null}
            <section className="panel" aria-label="Incidents">
              {inc.loading && !inc.data ? (
                <div className="panel-body"><Skeleton rows={6} /></div>
              ) : !inc.data?.incidents.length ? (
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
                      {inc.data.incidents.map((i) => (
                        <tr key={i.id}>
                          <td><Link href={`/monitors/${i.monitorId}`}>{i.monitorName}</Link></td>
                          <td className="num xsmall nowrap">{dateTime(i.startedAt)}</td>
                          <td className="num xsmall nowrap cell-full" data-label="Duration">{i.resolvedAt ? duration((i.resolvedAt - i.startedAt) / 1000) : <StatusLabel s="down" label="Ongoing" />}</td>
                          <td className="mono xsmall break c-wide-text cell-full">{i.cause}</td>
                          <td className="cell-full" data-label="Public note">
                            <NoteCell inc={i} onSaved={inc.refresh} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableWrap>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}

/** The note shown on /status for this incident; edited in place. */
function NoteCell({ inc, onSaved }: { inc: Inc; onSaved: () => Promise<void> }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const id = `note-${inc.id}`;
  const what = `${inc.monitorName} incident, ${dateTime(inc.startedAt)}`;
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
          await onSaved();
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
