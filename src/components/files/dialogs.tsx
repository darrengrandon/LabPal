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

export function MoveDialog({ entry, rootId = 'default', onClose, onMove }: { entry: FileEntry | null; rootId?: string; onClose: () => void; onMove: (dest: string) => void }) {
  return (
    <MoveTargetDialog
      open={!!entry}
      rootId={rootId}
      title={`Move ${entry?.name ?? ''}`}
      initialDir={entry ? parentOf(entry.path) : ''}
      excludePaths={entry ? [entry.path] : []}
      disabledFor={(dir) => !entry || parentOf(entry.path) === dir}
      onClose={onClose}
      onMove={onMove}
    />
  );
}

export function BulkMoveDialog({
  open,
  rootId = 'default',
  count,
  initialDir,
  excludePaths,
  onClose,
  onMove,
}: {
  open: boolean;
  rootId?: string;
  count: number;
  initialDir: string;
  excludePaths: string[];
  onClose: () => void;
  onMove: (dest: string) => void;
}) {
  return (
    <MoveTargetDialog
      open={open}
      rootId={rootId}
      title={`Move ${count} ${count === 1 ? 'item' : 'items'}`}
      initialDir={initialDir}
      excludePaths={excludePaths}
      disabledFor={(dir) => dir === initialDir}
      onClose={onClose}
      onMove={onMove}
    />
  );
}

function MoveTargetDialog({
  open,
  rootId,
  title,
  initialDir,
  excludePaths,
  disabledFor,
  onClose,
  onMove,
}: {
  open: boolean;
  rootId: string;
  title: string;
  initialDir: string;
  excludePaths: string[];
  disabledFor: (dir: string) => boolean;
  onClose: () => void;
  onMove: (dest: string) => void;
}) {
  const [dir, setDir] = useState(initialDir);
  const [loaded, setLoaded] = useState<{ key: string; items: FileEntry[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [lastOpen, setLastOpen] = useState(open);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) {
      setDir(initialDir);
      setErr(null);
    }
  }
  const excludeKey = excludePaths.join('\0');
  const reqKey = `${rootId}\n${dir}`;
  useEffect(() => {
    if (!open) return;
    const excluded = new Set(excludeKey ? excludeKey.split('\0') : []);
    const qs = new URLSearchParams({ path: dir });
    if (rootId && rootId !== 'default') qs.set('root', rootId);
    apiFetch<{ entries: FileEntry[] }>(`/api/files/list?${qs.toString()}`)
      .then((r) => setLoaded({ key: reqKey, items: r.entries.filter((e) => e.type === 'dir' && !excluded.has(e.path)) }))
      .catch((e: Error) => setErr(e.message));
  }, [dir, open, excludeKey, rootId, reqKey]);
  const dirs = loaded?.key === reqKey ? loaded.items : null;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={() => onMove(dir)} disabled={!open || disabledFor(dir)}>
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

export function PreviewDialog({ entry, rootId = 'default', onClose }: { entry: FileEntry | null; rootId?: string; onClose: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!entry || (entry.kind !== 'code' && entry.kind !== 'text')) return;
    fetch(rawUrl(entry.path, false, rootId), { headers: { range: 'bytes=0-524287' } })
      .then(async (r) => {
        if (!r.ok && r.status !== 206) throw new ApiError(`Preview failed (${r.status})`, r.status);
        setText(await r.text());
      })
      .catch((e: Error) => setErr(e.message));
  }, [entry, rootId]);
  if (!entry) return <Dialog open={false} onClose={onClose} title="">{null}</Dialog>;
  const url = rawUrl(entry.path, false, rootId);
  return (
    <Dialog
      open
      wide
      onClose={onClose}
      title={entry.name}
      footer={
        <a className="btn" href={rawUrl(entry.path, true, rootId)} download={entry.name}>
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
