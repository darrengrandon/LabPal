'use client';
import { useState } from 'react';
import { apiFetch, ApiError, useHydrated, useNow } from '../client';
import { Field, Notice } from '../ui';
import { inWindow } from '@/lib/alerting';
import type { Settings } from './types';

const zones = (): string[] => {
  try {
    return Intl.supportedValuesOf('timeZone');
  } catch {
    return [];
  }
};
const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/** Global alert quiet hours: alerts are held inside the window and sent when it ends. */
export function QuietSection({ s, refresh, serverNow }: { s: Settings; refresh: () => Promise<void>; serverNow?: number }) {
  const q = s.quietHours;
  const hydrated = useHydrated();
  const [zoneTouched, setZoneTouched] = useState(false);
  // Before quiet hours were ever set, suggest this browser's time zone after hydration.
  const [draft, setDraft] = useState(() => ({ ...q }));
  const shownZone = !zoneTouched && !q.enabled && q.timeZone === 'UTC' && hydrated ? browserZone() : draft.timeZone;
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const now = useNow(60_000, serverNow);
  const save = async (next: typeof draft, text: string) => {
    try {
      await apiFetch('/api/settings', { method: 'PATCH', json: { quietHours: next } });
      setMsg({ ok: true, text });
      await refresh();
    } catch (e) {
      // Say which field was refused (e.g. "Unknown time zone"), not just "Invalid input".
      const fields = e instanceof ApiError && e.fields ? Object.values(e.fields) : [];
      setMsg({ ok: false, text: fields.length ? fields.join('. ') : (e as Error).message });
    }
  };
  const quietNow = q.enabled && inWindow(now, q.start, q.end, q.timeZone);
  return (
    <section className="panel" aria-labelledby="quiet-h">
      <div className="panel-head">
        <h2 id="quiet-h">Alert quiet hours</h2>
      </div>
      <form
        className="panel-body stack"
        onSubmit={(e) => {
          e.preventDefault();
          const next = { ...draft, timeZone: shownZone };
          void save(next, next.enabled ? `Quiet hours saved: ${next.start} to ${next.end}, ${next.timeZone}.` : 'Quiet hours are off.');
        }}
      >
        {msg ? <Notice tone={msg.ok ? 'info' : 'error'}>{msg.text}</Notice> : null}
        <p className="small muted">
          Inside quiet hours alerts are not sent; each one is recorded in the notification log as held. When quiet hours end, a monitor that is still down (or came back up after a down alert) is announced. Monitors can opt out or set their own hours.
        </p>
        <label className="check">
          <input type="checkbox" checked={draft.enabled} onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} />
          Hold alerts during quiet hours
        </label>
        <div className="grid-2">
          <Field label="From" htmlFor="qh-start" hint="Local time in the zone below">
            <input id="qh-start" className="input mono" type="time" required value={draft.start} onChange={(e) => setDraft({ ...draft, start: e.target.value })} disabled={!draft.enabled} aria-describedby="qh-start-hint" />
          </Field>
          <Field label="Until" htmlFor="qh-end" hint="May run past midnight, e.g. 22:00 to 07:00">
            <input id="qh-end" className="input mono" type="time" required value={draft.end} onChange={(e) => setDraft({ ...draft, end: e.target.value })} disabled={!draft.enabled} aria-describedby="qh-end-hint" />
          </Field>
          <Field label="Time zone" htmlFor="qh-tz" hint="Also used by monitors with their own quiet hours">
            <input id="qh-tz" className="input mono" list="qh-tz-list" required value={shownZone} onChange={(e) => { setZoneTouched(true); setDraft({ ...draft, timeZone: e.target.value }); }} disabled={!draft.enabled} aria-describedby="qh-tz-hint" />
            <datalist id="qh-tz-list">
              {hydrated ? zones().map((z) => (
                <option key={z} value={z} />
              )) : null}
            </datalist>
          </Field>
        </div>
        <div className="row-wrap">
          <button type="submit" className="btn">Save quiet hours</button>
          {q.enabled ? <span className="xsmall muted" role="status">{quietNow ? 'Quiet hours are on now.' : 'Outside quiet hours now.'}</span> : null}
        </div>
      </form>
    </section>
  );
}
