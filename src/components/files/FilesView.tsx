'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react';
import type { FileEntry, FileKind } from '@/lib/types';
import { bytesStr, dateTime } from '@/lib/format';
import { apiFetch, ApiError } from '../client';
import { ConfirmDialog, Dialog, Empty, Field, Notice, Skeleton } from '../ui';
import {
  IconArchive,
  IconChevron,
  IconClose,
  IconCode,
  IconDoc,
  IconDownload,
  IconEdit,
  IconFile,
  IconFolder,
  IconFolderPlus,
  IconImage,
  IconMove,
  IconMusic,
  IconSearch,
  IconTrash,
  IconUpload,
  IconVideo,
  IconArrowUp,
  IconMore,
} from '../icons';
import { useUploads, UploadPanel } from './uploads';

const KIND_ICON: Record<FileKind, typeof IconFile> = {
  dir: IconFolder,
  image: IconImage,
  video: IconVideo,
  audio: IconMusic,
  pdf: IconDoc,
  code: IconCode,
  text: IconDoc,
  archive: IconArchive,
  other: IconFile,
};

export const rawUrl = (p: string, download = false) => `/api/files/raw?path=${encodeURIComponent(p)}${download ? '&download=1' : ''}`;
const parentOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');

export function FilesView() {
  const router = useRouter();
  const sp = useSearchParams();
  const path = sp.get('path') ?? '';
  // Deep link from the command palette: &open=<name> previews that file once the folder loads.
  const openName = sp.get('open');
  const [listing, setListing] = useState<{ path: string; entries: FileEntry[]; error: string | null } | null>(null);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<{ key: string; items: FileEntry[] } | null>(null);
  const [preview, setPreview] = useState<FileEntry | null>(null);
  const [actions, setActions] = useState<FileEntry | null>(null);
  const [renaming, setRenaming] = useState<FileEntry | null>(null);
  const [moving, setMoving] = useState<FileEntry | null>(null);
  const [deleting, setDeleting] = useState<FileEntry | null>(null);
  const [mkdirOpen, setMkdirOpen] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const [reloadKey, setReloadKey] = useState(0);
  const load = useCallback(() => setReloadKey((k) => k + 1), []);
  useEffect(() => {
    let alive = true;
    apiFetch<{ entries: FileEntry[] }>(`/api/files/list?path=${encodeURIComponent(path)}`)
      .then((r) => {
        if (!alive) return;
        setListing({ path, entries: r.entries, error: null });
        if (!openName) return;
        const target = r.entries.find((e) => e.type === 'file' && e.name === openName);
        if (target) setPreview(target);
        else setNotice({ tone: 'error', text: `File not found: ${openName}` });
      })
      .catch((e: Error) => alive && setListing({ path, entries: [], error: e.message }));
    return () => {
      alive = false;
    };
  }, [path, reloadKey, openName]);

  const term = q.trim();
  const searchKey = term ? `${path}\n${term}` : '';
  useEffect(() => {
    if (!searchKey) return;
    const [p, t] = searchKey.split('\n');
    const timer = setTimeout(async () => {
      try {
        const r = await apiFetch<{ results: FileEntry[] }>(`/api/files/search?q=${encodeURIComponent(t!)}&path=${encodeURIComponent(p!)}`);
        setFound({ key: searchKey, items: r.results });
      } catch (e) {
        setFound({ key: searchKey, items: [] });
        setNotice({ tone: 'error', text: (e as Error).message });
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [searchKey]);

  const current = listing?.path === path ? listing : null;
  const entries = current?.entries ?? null;
  const error = current?.error ?? null;
  const searching = !!searchKey && found?.key !== searchKey;
  const results = searchKey ? (found?.key === searchKey ? found.items : null) : null;

  const uploads = useUploads(path, load);
  const go = (p: string) => {
    setQ('');
    router.push(p ? `/files?path=${encodeURIComponent(p)}` : '/files', { scroll: false });
  };
  const open = (e: FileEntry) => (e.type === 'dir' ? go(e.path) : setPreview(e));

  const crumbs = path ? path.split('/') : [];
  const list = searchKey ? results : entries;

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files.length) uploads.add(Array.from(e.dataTransfer.files));
  };

  async function op(body: Record<string, string>, done: string) {
    try {
      await apiFetch('/api/files/op', { method: 'POST', json: body });
      setNotice({ tone: 'info', text: done });
      load();
      return true;
    } catch (e) {
      setNotice({ tone: 'error', text: (e as Error).message });
      return false;
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1>Files</h1>
        <span className="spacer" />
        <div className="row-wrap">
          <button type="button" className="btn" onClick={() => setMkdirOpen(true)}>
            <IconFolderPlus />
            New folder
          </button>
          <button type="button" className="btn btn-primary" onClick={() => fileInput.current?.click()}>
            <IconUpload />
            Upload
          </button>
          <input
            ref={fileInput}
            type="file"
            multiple
            hidden
            data-testid="file-input"
            onChange={(e) => {
              if (e.target.files?.length) uploads.add(Array.from(e.target.files));
              e.target.value = '';
            }}
          />
        </div>
      </div>

      <div className="row-wrap">
        <nav aria-label="Folder path" className="crumbs" style={{ flex: '1 1 260px' }}>
          <button type="button" onClick={() => go('')} aria-current={path === '' ? 'page' : undefined}>
            Storage
          </button>
          {crumbs.map((c, i) => {
            const p = crumbs.slice(0, i + 1).join('/');
            return (
              <span key={p} className="row gap-1">
                <IconChevron width={14} height={14} aria-hidden style={{ color: 'var(--text-muted)' }} />
                <button type="button" onClick={() => go(p)} aria-current={p === path ? 'page' : undefined} className="truncate" style={{ maxWidth: 180 }}>
                  {c}
                </button>
              </span>
            );
          })}
        </nav>
        <div className="search-field">
          <IconSearch width={16} height={16} aria-hidden="true" />
          <label htmlFor="file-q" className="sr-only">Search files in this folder</label>
          <input id="file-q" className="input" type="search" placeholder="Search this folder" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      {notice ? (
        <Notice tone={notice.tone}>
          <span>{notice.text}</span>{' '}
          <button type="button" className="btn btn-ghost btn-icon notice-dismiss" onClick={() => setNotice(null)} aria-label="Dismiss message">
            <IconClose width={14} height={14} />
          </button>
        </Notice>
      ) : null}
      <UploadPanel state={uploads} />

      <section
        className="panel dropzone"
        data-over={dragOver}
        aria-label={results ? 'Search results' : 'Folder contents'}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
     >
        {error ? (
          <div className="panel-body stack">
            <Notice tone="error">{error}</Notice>
            <div>
              <button type="button" className="btn" onClick={() => go('')}>Back to storage root</button>
            </div>
          </div>
        ) : list === null || searching ? (
          <div className="panel-body"><Skeleton rows={6} height={24} /></div>
        ) : list.length === 0 ? (
          searchKey ? (
            <Empty title="No matches">Nothing in this folder or below matches “{q}”.</Empty>
          ) : (
            <>
            {path ? (
              <ul className="list">
                <li>
                  <button type="button" className="list-row" onClick={() => go(parentOf(path))}>
                    <IconArrowUp style={{ color: 'var(--text-muted)' }} />
                    <span className="muted">Up one level</span>
                  </button>
                </li>
              </ul>
            ) : null}
            <Empty
              title="This folder is empty"
              action={
                <button type="button" className="btn" onClick={() => fileInput.current?.click()}>
                  <IconUpload />
                  Upload files
                </button>
              }
           >
              Drop files here or use Upload. Large files are sent in 4 MB chunks.
            </Empty>
            </>
          )
        ) : (
          <ul className="list" aria-busy={searching}>
            {path && !results ? (
              <li>
                <button type="button" className="list-row" onClick={() => go(parentOf(path))}>
                  <IconArrowUp style={{ color: 'var(--text-muted)' }} />
                  <span className="muted">Up one level</span>
                </button>
              </li>
            ) : null}
            {list.map((e) => {
              const Icon = KIND_ICON[e.kind];
              return (
                <li key={e.path} className="file-row">
                  <button type="button" className="file-name" onClick={() => open(e)} title={e.path}>
                    <Icon />
                    <span className="stack-sm gap-0 min-0">
                      <span className="truncate">{e.name}</span>
                      {results ? <span className="xsmall muted mono truncate">{e.path}</span> : null}
                    </span>
                  </button>
                  <span className="c-wide num small muted r">{e.type === 'dir' ? '—' : bytesStr(e.size)}</span>
                  <span className="c-wide num small muted">{dateTime(e.mtime)}</span>
                  <button type="button" className="btn btn-ghost btn-icon" aria-label={`Actions for ${e.name}`} onClick={() => setActions(e)}>
                    <IconMore />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <Dialog open={!!actions} onClose={() => setActions(null)} title={actions?.name ?? ''}>
        {actions ? (
          <div className="stack-sm">
            <p className="xsmall muted mono break">{actions.path}{actions.type === 'file' ? ` · ${bytesStr(actions.size)}` : ''}</p>
            <button type="button" className="btn justify-start" onClick={() => { const e = actions; setActions(null); open(e); }}>
              {actions.type === 'dir' ? <IconFolder /> : <IconFile />}
              {actions.type === 'dir' ? 'Open folder' : 'Preview'}
            </button>
            {actions.type === 'file' ? (
              <a className="btn justify-start" href={rawUrl(actions.path, true)} download={actions.name} onClick={() => setActions(null)}>
                <IconDownload />
                Download
              </a>
            ) : null}
            <button type="button" className="btn justify-start" onClick={() => { setRenaming(actions); setActions(null); }}>
              <IconEdit />
              Rename
            </button>
            <button type="button" className="btn justify-start" onClick={() => { setMoving(actions); setActions(null); }}>
              <IconMove />
              Move
            </button>
            <button type="button" className="btn btn-danger justify-start" onClick={() => { setDeleting(actions); setActions(null); }}>
              <IconTrash />
              Delete
            </button>
          </div>
        ) : null}
      </Dialog>

      <PreviewDialog key={preview?.path ?? 'none'} entry={preview}
        onClose={() => {
          setPreview(null);
          if (openName) router.replace(path ? `/files?path=${encodeURIComponent(path)}` : '/files', { scroll: false });
        }}
      />
      <NameDialog
        open={mkdirOpen}
        title="New folder"
        label="Folder name"
        initial=""
        submitLabel="Create"
        onClose={() => setMkdirOpen(false)}
        onSubmit={async (name) => (await op({ op: 'mkdir', path, name }, `Created ${name}`)) && setMkdirOpen(false)}
      />
      <NameDialog
        open={!!renaming}
        title="Rename"
        label="New name"
        initial={renaming?.name ?? ''}
        submitLabel="Rename"
        onClose={() => setRenaming(null)}
        onSubmit={async (name) => renaming && (await op({ op: 'rename', path: renaming.path, name }, `Renamed to ${name}`)) && setRenaming(null)}
      />
      <MoveDialog
        entry={moving}
        onClose={() => setMoving(null)}
        onMove={async (dest) => moving && (await op({ op: 'move', path: moving.path, dest }, `Moved ${moving.name} to /${dest}`)) && setMoving(null)}
      />
      <ConfirmDialog
        open={!!deleting}
        title={deleting?.type === 'dir' ? 'Delete folder' : 'Delete file'}
        body={
          <>
            Delete <strong className="break">{deleting?.name}</strong>
            {deleting?.type === 'dir' ? ' and everything inside it' : ''}? This cannot be undone.
          </>
        }
        confirmLabel="Delete"
        danger
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (deleting) await op({ op: 'delete', path: deleting.path }, `Deleted ${deleting.name}`);
          setDeleting(null);
        }}
      />
    </div>
  );
}

function NameDialog({ open, title, label, initial, submitLabel, onClose, onSubmit }: { open: boolean; title: string; label: string; initial: string; submitLabel: string; onClose: () => void; onSubmit: (name: string) => void }) {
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

function MoveDialog({ entry, onClose, onMove }: { entry: FileEntry | null; onClose: () => void; onMove: (dest: string) => void }) {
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

function PreviewDialog({ entry, onClose }: { entry: FileEntry | null; onClose: () => void }) {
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
