'use client';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { apiFetch } from '../client';
import { ConfirmDialog, Dialog, Notice } from '../ui';
import { IconDownload, IconUpload } from '../icons';
import { bytesStr } from '@/lib/format';

type Summary = {
  source: 'labpal' | 'uptime-kuma';
  dryRun: boolean;
  created: { monitors: number; channels: number; racks: number; maintenance: number };
  updated: { hosts: number; racks: number; settings: number };
  skipped: { kind: string; name: string; reason: string }[];
};

const EXPORTS = [
  { kind: 'monitors', label: 'Monitors', note: 'status, targets, 24 h / 7 d / 30 d uptime' },
  { kind: 'incidents', label: 'Incidents', note: 'every incident with start, end and cause' },
  { kind: 'events', label: 'Events', note: 'the event log, for the retention period' },
] as const;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function summaryLine(s: Summary) {
  const c = s.created;
  const parts = [plural(c.monitors, 'monitor'), plural(c.channels, 'alert channel'), plural(c.racks, 'rack'), plural(c.maintenance, 'maintenance window')];
  const u = s.updated;
  const updates = [u.racks ? plural(u.racks, 'rack') : '', u.hosts ? plural(u.hosts, 'device placement') : '', u.settings ? plural(u.settings, 'status page setting') : ''].filter(Boolean);
  return { creates: parts.join(', '), updates: updates.join(', ') };
}

export function BackupSection({ demo }: { demo: boolean }) {
  const router = useRouter();
  const restoreInput = useRef<HTMLInputElement>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [restored, setRestored] = useState(false);
  const [preview, setPreview] = useState<{ name: string; raw: unknown; csv: boolean; summary: Summary } | null>(null);
  const [importing, setImporting] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);

  const pickImport = async (file: File | undefined) => {
    if (!file) return;
    setMsg(null);
    let raw: unknown;
    // A CSV monitor list is sent as text and parsed on the server, like a Kuma backup's monitors.
    const csv = /\.csv$/i.test(file.name) || file.type === 'text/csv';
    try {
      raw = csv ? { format: 'kuma-csv', csv: await file.text() } : JSON.parse(await file.text());
    } catch {
      setMsg({ tone: 'error', text: `${file.name} is not a JSON file.` });
      return;
    }
    try {
      const summary = await apiFetch<Summary>('/api/backup/import?dryRun=1', { method: 'POST', json: raw });
      setPreview({ name: file.name, raw, csv, summary });
    } catch (e) {
      setMsg({ tone: 'error', text: (e as Error).message });
    }
  };

  const runImport = async () => {
    if (!preview) return;
    setImporting(true);
    try {
      const s = await apiFetch<Summary>('/api/backup/import', { method: 'POST', json: preview.raw });
      const { creates } = summaryLine(s);
      setMsg({ tone: 'info', text: `Imported ${creates}${s.skipped.length ? `; ${plural(s.skipped.length, 'item')} skipped` : ''}.` });
      setPreview(null);
    } catch (e) {
      setMsg({ tone: 'error', text: (e as Error).message });
    } finally {
      setImporting(false);
    }
  };

  const runRestore = async () => {
    if (!restoreFile) return;
    setRestoring(true);
    setMsg(null);
    try {
      await apiFetch('/api/backup/db', { method: 'POST', body: restoreFile, headers: { 'content-type': 'application/octet-stream' } });
      setRestored(true);
      setMsg({ tone: 'info', text: `Restored from ${restoreFile.name}. The previous database was kept as a safety copy in the data directory.` });
    } catch (e) {
      setMsg({ tone: 'error', text: (e as Error).message });
    } finally {
      setRestoring(false);
      setRestoreFile(null);
    }
  };

  const nothingToDo = preview && Object.values(preview.summary.created).every((n) => n === 0) && Object.values(preview.summary.updated).every((n) => n === 0);
  const lines = preview ? summaryLine(preview.summary) : null;

  return (
    <section className="panel" aria-labelledby="backup-h">
      <div className="panel-head">
        <h2 id="backup-h">Backup and export</h2>
      </div>
      <div className="panel-body stack">
        {msg ? (
          <Notice tone={msg.tone}>
            {msg.text}
            {restored ? (
              <>
                {' '}
                <button type="button" className="btn btn-ghost" onClick={() => {
                    router.replace('/');
                    router.refresh();
                  }}
                >
                  Reload LabPal
                </button>
              </>
            ) : null}
          </Notice>
        ) : null}

        <div className="stack-sm">
          <h3 className="small">Database snapshot</h3>
          <p className="small muted">
            Everything: monitors, their history, settings, the admin password and alert credentials. Store it as you would a password. Restoring replaces all current data.
          </p>
          <div className="row-wrap">
            <a className="btn" href="/api/backup/db" download>
              <IconDownload />
              Download snapshot
            </a>
            <button type="button" className="btn btn-ghost" onClick={() => restoreInput.current?.click()} disabled={demo} title={demo ? 'Not available in demo mode' : undefined}>
              <IconUpload />
              Restore from snapshot
            </button>
            <input
              ref={restoreInput}
              type="file"
              accept=".db,.sqlite,.sqlite3,application/vnd.sqlite3,application/x-sqlite3"
              hidden
              aria-label="Snapshot file to restore"
              onChange={(e) => {
                setRestoreFile(e.target.files?.[0] ?? null);
                e.target.value = '';
              }}
            />
          </div>
        </div>

        <div className="stack-sm">
          <h3 className="small">Configuration</h3>
          <p className="small muted">
            Monitors, alert channels, maintenance windows, racks and device placement, without history. Import merges: nothing is deleted, and monitors or channels that already exist are kept.
            Uptime Kuma 1.x backups (Settings, Backup, Export) are accepted too, and so are CSV monitor lists with a header row: name and type, plus any of url, hostname, port, interval, retries, timeout, keyword and active.
          </p>
          <div className="row-wrap">
            <a className="btn" href="/api/backup/config" download>
              <IconDownload />
              Export configuration
            </a>
            <button type="button" className="btn btn-ghost" onClick={() => importInput.current?.click()}>
              <IconUpload />
              Import file
            </button>
            <input
              ref={importInput}
              type="file"
              accept=".json,application/json,.csv,text/csv"
              hidden
              aria-label="Configuration or Uptime Kuma backup to import"
              onChange={(e) => {
                void pickImport(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </div>
        </div>

        <div className="stack-sm">
          <h3 className="small">Data exports</h3>
          <ul className="list export-list">
            {EXPORTS.map((x) => (
              <li key={x.kind} className="list-row">
                <span className="stack-sm gap-0 min-0 grow">
                  <span className="w-medium">{x.label}</span>
                  <span className="xsmall muted">{x.note}</span>
                </span>
                <span className="export-actions">
                  <a className="btn btn-ghost" href={`/api/export/${x.kind}?format=csv`} download aria-label={`${x.label} as CSV`}>
                    CSV
                  </a>
                  <a className="btn btn-ghost" href={`/api/export/${x.kind}?format=json`} download aria-label={`${x.label} as JSON`}>
                    JSON
                  </a>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <ConfirmDialog
        open={!!restoreFile}
        title="Restore from snapshot"
        body={
          <>
            Replace all data with <strong className="break">{restoreFile?.name}</strong> ({restoreFile ? bytesStr(restoreFile.size) : ''})? Monitors, history, settings and the admin password become the
            snapshot&apos;s. The current database is kept as a safety copy in the data directory. If the snapshot has a different password, you sign in again with that one.
          </>
        }
        confirmLabel="Restore"
        danger
        busy={restoring}
        onClose={() => setRestoreFile(null)}
        onConfirm={() => void runRestore()}
      />

      <Dialog
        open={!!preview}
        onClose={() => setPreview(null)}
        title={preview?.csv ? 'Import monitor list' : preview?.summary.source === 'uptime-kuma' ? 'Import Uptime Kuma backup' : 'Import configuration'}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setPreview(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={() => void runImport()} disabled={importing || !!nothingToDo}>
              {importing ? 'Importing…' : 'Import'}
            </button>
          </>
        }
      >
        {preview && lines ? (
          <div className="stack-sm small">
            <p className="break">
              <span className="muted">File</span> <span className="mono">{preview.name}</span>
            </p>
            <p>
              <span className="muted">Adds</span> {lines.creates}.
            </p>
            {lines.updates ? (
              <p>
                <span className="muted">Updates</span> {lines.updates}.
              </p>
            ) : null}
            {nothingToDo ? <Notice tone="info">Everything in this file is already here.</Notice> : null}
            {preview.summary.skipped.length ? (
              <details>
                <summary>{plural(preview.summary.skipped.length, 'item')} skipped</summary>
                <ul className="list skip-list">
                  {preview.summary.skipped.map((s, i) => (
                    <li key={i} className="list-row wrap">
                      <span className="w-medium break">{s.name}</span>
                      <span className="xsmall muted">{s.kind}: {s.reason}</span>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </div>
        ) : null}
      </Dialog>
    </section>
  );
}
