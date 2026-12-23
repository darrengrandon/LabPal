'use client';
import { useEffect, useState, type FormEvent } from 'react';
import type { FileEntry } from '@/lib/types';
import { bytesStr, dateTime } from '@/lib/format';
import { apiFetch, ApiError } from '../client';
import { Dialog, Empty, Field, Notice, Skeleton } from '../ui';
import { IconDownload, IconFolder, IconArrowUp } from '../icons';
import { parentOf, rawUrl } from './paths';

export function NameDialog({ open, title, label, initial, submitLabel, onClose, onSubmit }: { open: boolean; title: string; label: string; initial: string; submitLabel: string; onClose: () => void; onSubmit: (name: string) => void }) {
  const [name, setName] = useState(initial);
  const [lastOpen, setLastOpen] = useState(open);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) setName(initial);
  }
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" form="name-form" className="btn btn-primary" disabled={!name.trim()}>{submitLabel}</button>
        </>
      }
   >
      <form
        id="name-form"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          if (name.trim()) onSubmit(name.trim());
        }}
     >
        <Field label={label} htmlFor="name-input" hint="Slashes are not allowed">
          <input id="name-input" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={255} autoFocus />
        </Field>
      </form>
    </Dialog>
  );
}

export function MoveDialog({ entry, onClose, onMove }: { entry: FileEntry | null; onClose: () => void; onMove: (dest: string) => void }) {
  const [dir, setDir] = useState('');
  const [loaded, setLoaded] = useState<{ dir: string; items: FileEntry[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [lastEntry, setLastEntry] = useState(entry);
  if (entry !== lastEntry) {
    setLastEntry(entry);
    if (entry) setDir(parentOf(entry.path));
  }
  useEffect(() => {
    if (!entry) return;
    apiFetch<{ entries: FileEntry[] }>(`/api/files/list?path=${encodeURIComponent(dir)}`)
      .then((r) => setLoaded({ dir, items: r.entries.filter((e) => e.type === 'dir' && e.path !== entry.path) }))
      .catch((e: Error) => setErr(e.message));
  }, [dir, entry]);
  const dirs = loaded?.dir === dir ? loaded.items : null;
  return (
    <Dialog
      open={!!entry}
      onClose={onClose}
      title={`Move ${entry?.name ?? ''}`}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={() => onMove(dir)} disabled={!entry || parentOf(entry.path) === dir}>
            Move here
          </button>
        </>
      }
   >
      <p className="small">
        Destination: <span className="mono break">/{dir}</span>
      </p>
      {err ? <Notice tone="error">{err}</Notice> : null}
      <ul className="list panel" style={{ maxHeight: 280, overflowY: 'auto' }}>
        {dir ? (
          <li>
            <button type="button" className="list-row" onClick={() => setDir(parentOf(dir))}>
              <IconArrowUp style={{ color: 'var(--text-muted)' }} />
              <span className="muted">Up one level</span>
            </button>
          </li>
        ) : null}
        {dirs === null ? (
          <li className="panel-body"><Skeleton rows={3} /></li>
        ) : dirs.length === 0 ? (
          <li className="list-row small muted">No subfolders</li>
        ) : (
          dirs.map((d) => (
            <li key={d.path}>
              <button type="button" className="list-row" onClick={() => setDir(d.path)}>
                <IconFolder style={{ color: 'var(--text-muted)' }} />
                <span className="truncate">{d.name}</span>
              </button>
            </li>
          ))
        )}
      </ul>
    </Dialog>
  );
}

export function PreviewDialog({ entry, onClose }: { entry: FileEntry | null; onClose: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!entry || (entry.kind !== 'code' && entry.kind !== 'text')) return;
    fetch(rawUrl(entry.path), { headers: { range: 'bytes=0-524287' } })
      .then(async (r) => {
        if (!r.ok && r.status !== 206) throw new ApiError(`Preview failed (${r.status})`, r.status);
        setText(await r.text());
      })
      .catch((e: Error) => setErr(e.message));
  }, [entry]);
  if (!entry) return <Dialog open={false} onClose={onClose} title="">{null}</Dialog>;
  const url = rawUrl(entry.path);
  return (
    <Dialog
      open
      wide
      onClose={onClose}
      title={entry.name}
      footer={
        <a className="btn" href={rawUrl(entry.path, true)} download={entry.name}>
          <IconDownload />
          Download
        </a>
      }
   >
      <p className="xsmall muted mono">
        {bytesStr(entry.size)} · {dateTime(entry.mtime)}
      </p>
      <div className="preview">
        {entry.kind === 'image' ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt={entry.name} />
        ) : entry.kind === 'video' ? (
          <video src={url} controls preload="metadata" aria-label={entry.name} />
        ) : entry.kind === 'audio' ? (
          <audio src={url} controls preload="metadata" aria-label={entry.name} style={{ width: '90%' }} />
        ) : entry.kind === 'pdf' ? (
          <iframe src={url} title={`PDF preview of ${entry.name}`} />
        ) : entry.kind === 'code' || entry.kind === 'text' ? (
          err ? (
            <p className="error-text">{err}</p>
          ) : text === null ? (
            <div className="w-full p-4"><Skeleton rows={8} height={12} /></div>
          ) : (
            <pre tabIndex={0} aria-label={`Contents of ${entry.name}`}>
              {text}
              {entry.size> 524288 ? '\n… preview truncated at 512 KB' : ''}
            </pre>
          )
        ) : (
          <Empty title="No preview for this file type">Download it to open it locally.</Empty>
        )}
      </div>
    </Dialog>
  );
}
