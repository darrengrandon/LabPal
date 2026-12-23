'use client';
import { useState, type FormEvent } from 'react';
import type { MonitorView } from '@/lib/types';
import { dateTime, toLocalInput } from '@/lib/format';
import { apiFetch, ApiError, usePoll, useNow } from '../client';
import { ConfirmDialog, Dialog, Empty, Field, Notice, Skeleton, StatusLabel } from '../ui';
import { IconPlus, IconTrash } from '../icons';

type Win = { id: number; title: string; startsAt: number; endsAt: number; monitorIds: number[] };

export function MaintenanceTab({ monitors }: { monitors: MonitorView[] }) {
  const { data, error, loading, refresh } = usePoll<{ windows: Win[] }>('/api/maintenance', 30_000);
  const now = useNow(30_000);
  const [openedAt, setOpenedAt] = useState<number | null>(null);
  const [del, setDel] = useState<Win | null>(null);
  const [busy, setBusy] = useState(false);
  const windows = data?.windows ?? [];
  const name = (id: number) => monitors.find((m) => m.id === id)?.name ?? `#${id}`;

  return (
    <section className="panel" aria-labelledby="maint-h">
      <div className="panel-head">
        <h2 id="maint-h">Maintenance windows</h2>
        <span className="spacer" />
        <button type="button" className="btn" onClick={() => setOpenedAt(Date.now())}>
          <IconPlus />
          Schedule
        </button>
      </div>
      {error ? <div className="panel-body"><Notice tone="error">{error}</Notice></div> : null}
      {loading ? (
        <div className="panel-body"><Skeleton rows={3} /></div>
      ) : windows.length === 0 ? (
        <Empty title="No maintenance scheduled">During a window, failed checks are recorded as maintenance: no incidents, no alerts, no uptime penalty.</Empty>
      ) : (
        <ul className="list">
          {windows.map((w) => {
            const state = now < w.startsAt ? 'Scheduled' : now < w.endsAt ? 'Active' : 'Ended';
            return (
              <li key={w.id} className="list-row" style={{ flexWrap: 'wrap' }}>
                <span className="stack-sm" style={{ gap: 2, flex: '1 1 240px', minWidth: 0 }}>
                  <span style={{ fontWeight: 500 }} className="truncate">{w.title}</span>
                  <span className="xsmall muted num">
                    {dateTime(w.startsAt)} → {dateTime(w.endsAt)}
                  </span>
                  <span className="xsmall muted truncate">{w.monitorIds.length ? w.monitorIds.map(name).join(', ') : 'All monitors'}</span>
                </span>
                <span className="row" style={{ marginLeft: 'auto' }}>
                  {state === 'Active' ? <StatusLabel s="maintenance" label="Active" /> : <span className="chip">{state}</span>}
                  <button type="button" className="btn btn-ghost btn-icon" aria-label={`Delete ${w.title}`} onClick={() => setDel(w)}>
                    <IconTrash />
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {openedAt !== null ? (
        <MaintenanceDialog key={openedAt} openedAt={openedAt} onClose={() => setOpenedAt(null)} monitors={monitors} onSaved={() => { setOpenedAt(null); void refresh(); }} />
      ) : null}
      <ConfirmDialog
        open={!!del}
        title="Delete maintenance window"
        body={<>Delete <strong>{del?.title}</strong>? Past heartbeats keep their maintenance status.</>}
        confirmLabel="Delete"
        danger
        busy={busy}
        onClose={() => setDel(null)}
        onConfirm={async () => {
          if (!del) return;
          setBusy(true);
          await apiFetch(`/api/maintenance/${del.id}`, { method: 'DELETE' }).catch(() => {});
          setBusy(false);
          setDel(null);
          void refresh();
        }}
      />
    </section>
  );
}

function MaintenanceDialog({ openedAt, onClose, onSaved, monitors }: { openedAt: number; onClose: () => void; onSaved: () => void; monitors: MonitorView[] }) {
  const nextHour = Math.ceil(openedAt / 3600_000) * 3600_000;
  const [title, setTitle] = useState('');
  const [start, setStart] = useState(() => toLocalInput(nextHour));
  const [end, setEnd] = useState(() => toLocalInput(nextHour + 3600_000));
  const [ids, setIds] = useState<number[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/maintenance', { method: 'POST', json: { title, startsAt: new Date(start).getTime(), endsAt: new Date(end).getTime(), monitorIds: ids } });
      onSaved();
    } catch (ex) {
      setErr((ex as Error).message);
      if (ex instanceof ApiError && ex.fields) setFields(ex.fields);
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title="Schedule maintenance"
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" form="maint-form" className="btn btn-primary">Schedule</button>
        </>
      }
    >
      <form id="maint-form" className="stack" onSubmit={submit}>
        {err ? <Notice tone="error">{err}</Notice> : null}
        <Field label="Title" htmlFor="mw-title" error={fields.title}>
          <input id="mw-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={120} placeholder="UPS battery swap" />
        </Field>
        <div className="grid-2">
          <Field label="Starts" htmlFor="mw-start">
            <input id="mw-start" className="input mono" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} required />
          </Field>
          <Field label="Ends" htmlFor="mw-end" error={fields.endsAt}>
            <input id="mw-end" className="input mono" type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} required />
          </Field>
        </div>
        <fieldset className="field">
          <legend className="label">Monitors (none selected = all)</legend>
          <div className="row-wrap">
            {monitors.map((m) => (
              <label key={m.id} className="check">
                <input type="checkbox" checked={ids.includes(m.id)} onChange={(e) => setIds(e.target.checked ? [...ids, m.id] : ids.filter((x) => x !== m.id))} />
                {m.name}
              </label>
            ))}
          </div>
        </fieldset>
      </form>
    </Dialog>
  );
}
