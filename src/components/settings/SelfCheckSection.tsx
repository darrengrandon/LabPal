'use client';
import { useEffect, useState } from 'react';
import { apiFetch } from '../client';
import { Notice, StatusLabel, type StatusKind } from '../ui';
import { dateTime } from '@/lib/format';
import type { Settings } from './types';

type Level = 'ok' | 'warn' | 'error' | 'info';
type Item = { id: string; label: string; level: Level; summary: string; detail?: string };
type Report = { at: number; version: string; items: Item[] };
type Update =
  | { state: 'off' }
  | { state: 'demo'; current: string }
  | { state: 'current'; current: string; latest: string; checkedAt: number }
  | { state: 'available'; current: string; latest: string; url: string; checkedAt: number }
  | { state: 'failed'; current: string; error: string; checkedAt: number };

/** Level as status icon + text (never colour alone). */
const LEVEL: Record<Level, { s: StatusKind; label: string }> = {
  ok: { s: 'up', label: 'OK' },
  warn: { s: 'degraded', label: 'Warning' },
  error: { s: 'down', label: 'Problem' },
  info: { s: 'unknown', label: 'Info' },
};

/** System Self-Check: runs on request; the release check is a separate opt-in. */
export function SelfCheckSection({ s, refresh }: { s: Settings; refresh: () => Promise<void> }) {
  const [report, setReport] = useState<Report | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [update, setUpdate] = useState<Update | null>(null);
  const [checking, setChecking] = useState(false);
  const [optimistic, setOptimistic] = useState<boolean | null>(null);
  const updatesOn = optimistic ?? s.updateCheck;

  const run = async () => {
    setRunning(true);
    setError(null);
    try {
      setReport(await apiFetch<Report>('/api/selfcheck'));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRunning(false);
    }
  };
  const checkUpdate = async (force: boolean) => {
    setChecking(true);
    try {
      setUpdate(await apiFetch<Update>(`/api/selfcheck/update${force ? '?force=1' : ''}`));
    } catch (e) {
      setUpdate({ state: 'failed', current: '', error: (e as Error).message, checkedAt: Date.now() });
    } finally {
      setChecking(false);
    }
  };
  // The release check runs in the background once the admin has turned it on; the page never waits for it.
  useEffect(() => {
    if (!s.updateCheck) return;
    let live = true;
    void apiFetch<Update>('/api/selfcheck/update')
      .then((u) => live && setUpdate(u))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [s.updateCheck]);

  const failed = report?.items.filter((i) => i.level === 'error').length ?? 0;
  const warned = report?.items.filter((i) => i.level === 'warn').length ?? 0;
  return (
    <section className="panel" aria-labelledby="selfcheck-h">
      <div className="panel-head">
        <h2 id="selfcheck-h">System self-check</h2>
        <span className="spacer" />
        <button type="button" className="btn" onClick={() => void run()} disabled={running} aria-busy={running}>
          {running ? 'Checking' : report ? 'Run again' : 'Run self-check'}
        </button>
      </div>
      <div className="panel-body stack">
        {error ? <Notice tone="error">{error}</Notice> : null}
        {report ? (
          <>
            <p className="small" role="status">
              {failed ? `${failed} problem${failed === 1 ? '' : 's'}` : warned ? `${warned} warning${warned === 1 ? '' : 's'}` : 'Everything checked is working'}
              <span className="muted">
                {' '}
                · LabPal <span className="num">{report.version}</span> · <span className="num">{dateTime(report.at)}</span>
              </span>
            </p>
            <ul className="list">
              {report.items.map((i) => (
                <li key={i.id} className="list-row wrap">
                  <span className="stack-sm gap-1 min-0 grow">
                    <span className="w-medium">{i.label}</span>
                    <span className="small">{i.summary}</span>
                    {i.detail ? <span className="xsmall muted">{i.detail}</span> : null}
                  </span>
                  <StatusLabel s={LEVEL[i.level].s} label={LEVEL[i.level].label} />
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="small muted">Checks that the database accepts writes, the monitor scheduler is ticking, smartmontools and Docker are reachable, and history cleanup runs. Nothing leaves this machine.</p>
        )}

        <div className="stack-sm">
          <label className="check">
            <input
              type="checkbox"
              checked={updatesOn}
              onChange={async (e) => {
                const on = e.target.checked;
                setOptimistic(on);
                try {
                  await apiFetch('/api/settings', { method: 'PATCH', json: { updateCheck: on } });
                  await refresh();
                  if (on) await checkUpdate(false);
                  else setUpdate(null);
                } catch (ex) {
                  setError((ex as Error).message);
                } finally {
                  setOptimistic(null);
                }
              }}
            />
            <span>
              Check GitHub for new LabPal releases
              <span className="hint block">Off by default. When on, LabPal asks api.github.com for the latest release at most every 6 hours. Nothing about this install is sent.</span>
            </span>
          </label>
          {updatesOn ? (
            <div className="row-wrap">
              <span className="small" role="status" aria-live="polite">
                {checking || !update
                  ? 'Checking for a new release'
                  : update.state === 'available'
                    ? <>LabPal <span className="num">{update.latest}</span> is available (this is <span className="num">{update.current}</span>). <a href={update.url} target="_blank" rel="noopener noreferrer">Release notes</a></>
                    : update.state === 'current'
                      ? <>Up to date: <span className="num">{update.current}</span> is the latest release.</>
                      : update.state === 'demo'
                        ? 'Demo mode: no request is made.'
                        : update.state === 'failed'
                          ? `Could not check: ${update.error}.`
                          : 'Release check is off.'}
              </span>
              <button type="button" className="btn btn-ghost" onClick={() => void checkUpdate(true)} disabled={checking}>
                Check now
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
