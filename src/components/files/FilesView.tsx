'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { memo, startTransition, useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import type { FileEntry, FileKind } from '@/lib/types';
import { bytesStr } from '@/lib/format';
import { apiFetch } from '../client';
import { LocalTime } from '../LocalTime';
import { ConfirmDialog, Dialog, Empty, Notice, Skeleton } from '../ui';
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
import { useTransfers, type UploadEntryInput } from './TransferContext';
import { BulkMoveDialog, MoveDialog, NameDialog, PreviewDialog } from './dialogs';
import { parentOf, rawUrl } from './paths';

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

type WebkitEntry = {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (cb: (f: File) => void, err?: (e: Error) => void) => void;
  createReader?: () => { readEntries: (cb: (entries: WebkitEntry[]) => void, err?: (e: Error) => void) => void };
};

function joinRel(base: string, sub: string): string {
  return [base, sub].filter(Boolean).join('/');
}

async function readDroppedEntry(entry: WebkitEntry, baseDir: string, relPrefix: string, out: UploadEntryInput[]) {
  if (entry.isFile && entry.file) {
    const file = await new Promise<File>((resolve, reject) => entry.file!(resolve, reject));
    out.push({ file, dir: joinRel(baseDir, relPrefix), ensureDirs: Boolean(relPrefix) });
    return;
  }
  if (entry.isDirectory && entry.createReader) {
    const reader = entry.createReader();
    const children: WebkitEntry[] = [];
    for (;;) {
      const batch = await new Promise<WebkitEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
      if (!batch.length) break;
      children.push(...batch);
    }
    const nextPrefix = joinRel(relPrefix, entry.name);
    for (const child of children) {
      await readDroppedEntry(child, baseDir, nextPrefix, out);
    }
  }
}

async function collectDropEntries(dt: DataTransfer, baseDir: string): Promise<UploadEntryInput[]> {
  const items = Array.from(dt.items ?? []);
  const webkitEntries = items
    .map((it) => (it as unknown as { webkitGetAsEntry?: () => WebkitEntry | null }).webkitGetAsEntry?.() ?? null)
    .filter((e): e is WebkitEntry => e !== null);

  if (webkitEntries.length > 0) {
    const out: UploadEntryInput[] = [];
    for (const entry of webkitEntries) {
      await readDroppedEntry(entry, baseDir, '', out);
    }
    if (out.length > 0) return out;
  }

  return Array.from(dt.files ?? []).map((file) => {
    const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath ?? '';
    const sub = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
    return { file, dir: joinRel(baseDir, sub), ensureDirs: Boolean(sub) };
  });
}

const FILE_PAGE_SIZE = 150;

const FileRow = memo(function FileRow({
  e,
  checked,
  showPath,
  onToggle,
  onOpen,
  onActions,
}: {
  e: FileEntry;
  checked: boolean;
  showPath: boolean;
  onToggle: (p: string) => void;
  onOpen: (e: FileEntry) => void;
  onActions: (e: FileEntry) => void;
}) {
  const Icon = KIND_ICON[e.kind];
  return (
    <li className="file-row-select cv-row">
      <input
        type="checkbox"
        className="file-check"
        aria-label={`Select ${e.name}`}
        checked={checked}
        onChange={() => onToggle(e.path)}
      />
      <button type="button" className="file-name" onClick={() => onOpen(e)} title={e.path}>
        <Icon />
        <span className="stack-sm gap-0 min-0">
          <span className="truncate">{e.name}</span>
          {showPath ? <span className="xsmall muted mono truncate">{e.path}</span> : null}
        </span>
      </button>
      <span className="c-wide num small muted r">{e.type === 'dir' ? '—' : bytesStr(e.size)}</span>
      <LocalTime ts={e.mtime} className="c-wide num small muted" />
      <button type="button" className="btn btn-ghost btn-icon" aria-label={`Actions for ${e.name}`} onClick={() => onActions(e)}>
        <IconMore />
      </button>
    </li>
  );
});

export function FilesView({
  initial,
}: {
  initial?: { path: string; entries: FileEntry[]; error: string | null };
} = {}) {
  const router = useRouter();
  const sp = useSearchParams();
  const path = sp.get('path') ?? '';
  // Deep link from the command palette: &open=<name> previews that file once the folder loads.
  const openName = sp.get('open');
  const [listing, setListing] = useState<{ path: string; entries: FileEntry[]; error: string | null } | null>(
    () => (initial && initial.path === path ? initial : null),
  );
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
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [bulkMoveOpen, setBulkMoveOpen] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const transfers = useTransfers();

  const [visibleLimit, setVisibleLimit] = useState<{ key: string; n: number }>({ key: '', n: FILE_PAGE_SIZE });
  const sentinelRef = useRef<HTMLLIElement>(null);

  const [reloadKey, setReloadKey] = useState(0);
  const load = useCallback(() => setReloadKey((k) => k + 1), []);
  useEffect(() => transfers.subscribeDone(load), [transfers, load]);
  const skippedInitialRef = useRef(false);

  useEffect(() => {
    if (!skippedInitialRef.current && initial && initial.path === path && !openName && reloadKey === 0) {
      skippedInitialRef.current = true;
      return;
    }
    skippedInitialRef.current = true;
    const ac = new AbortController();
    apiFetch<{ entries: FileEntry[] }>(`/api/files/list?path=${encodeURIComponent(path)}`, { signal: ac.signal })
      .then((r) => {
        if (ac.signal.aborted) return;
        setListing({ path, entries: r.entries, error: null });
        if (!openName) return;
        const target = r.entries.find((e) => e.type === 'file' && e.name === openName);
        if (target) setPreview(target);
        else setNotice({ tone: 'error', text: `File not found: ${openName}` });
      })
      .catch((e: Error) => {
        if (!ac.signal.aborted) setListing({ path, entries: [], error: e.message });
      });
    return () => ac.abort();
  }, [path, reloadKey, openName, initial]);

  const term = q.trim();
  const searchKey = term ? `${path}\n${term}` : '';
  useEffect(() => {
    if (!searchKey) return;
    const [p, t] = searchKey.split('\n');
    const ac = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const r = await apiFetch<{ results: FileEntry[] }>(`/api/files/search?q=${encodeURIComponent(t!)}&path=${encodeURIComponent(p!)}`, { signal: ac.signal });
        if (!ac.signal.aborted) setFound({ key: searchKey, items: r.results });
      } catch (e) {
        if (ac.signal.aborted) return;
        setFound({ key: searchKey, items: [] });
        setNotice({ tone: 'error', text: (e as Error).message });
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      ac.abort();
    };
  }, [searchKey]);

  const current = listing?.path === path ? listing : null;
  const entries = current?.entries ?? null;
  const error = current?.error ?? null;
  const searching = !!searchKey && found?.key !== searchKey;
  const results = searchKey ? (found?.key === searchKey ? found.items : null) : null;

  const go = useCallback(
    (p: string) => {
      setQ('');
      setSelected(new Set());
      startTransition(() => router.push(p ? `/files?path=${encodeURIComponent(p)}` : '/files', { scroll: false }));
    },
    [router],
  );
  const open = useCallback((e: FileEntry) => (e.type === 'dir' ? go(e.path) : setPreview(e)), [go]);

  const crumbs = useMemo(() => (path ? path.split('/') : []), [path]);
  const list = searchKey ? results : entries;
  const listKey = `${path}\n${searchKey}`;
  const shownLimit = visibleLimit.key === listKey ? visibleLimit.n : FILE_PAGE_SIZE;
  const visibleList = useMemo(() => (list && list.length > shownLimit ? list.slice(0, shownLimit) : list), [list, shownLimit]);
  const hasMore = Boolean(list && list.length > shownLimit);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (items) => {
        if (items.some((i) => i.isIntersecting)) {
          setVisibleLimit((prev) => ({ key: listKey, n: (prev.key === listKey ? prev.n : FILE_PAGE_SIZE) + FILE_PAGE_SIZE }));
        }
      },
      { rootMargin: '200px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, listKey, shownLimit]);

  const selectedPaths = useMemo(() => (list ? list.filter((e) => selected.has(e.path)).map((e) => e.path) : []), [list, selected]);
  const allSelected = Boolean(list && list.length > 0 && selectedPaths.length === list.length);

  const toggleOne = useCallback((p: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });
  }, []);

  const toggleAll = () => {
    if (!list) return;
    if (allSelected) setSelected(new Set());
    else setSelected(new Set(list.map((e) => e.path)));
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    void collectDropEntries(e.dataTransfer, path)
      .then((dropped) => {
        if (dropped.length) transfers.enqueueUploads(dropped);
      })
      .catch((err: Error) => setNotice({ tone: 'error', text: err.message }));
  };

  async function op(body: Record<string, string>, done: string) {
    try {
      await apiFetch('/api/files/op', { method: 'POST', json: body });
      setNotice({ tone: 'info', text: done });
      setSelected(new Set());
      load();
      return true;
    } catch (e) {
      setNotice({ tone: 'error', text: (e as Error).message });
      return false;
    }
  }

  async function bulkOp(payload: { op: 'move'; paths: string[]; dest: string } | { op: 'delete'; paths: string[] }) {
    try {
      const r = await apiFetch<{ ok: boolean; done: number; errors: { path: string; error: string }[] }>('/api/files/bulk', {
        method: 'POST',
        json: payload,
      });
      if (r.errors.length > 0) {
        setNotice({ tone: 'error', text: `${r.done} succeeded, ${r.errors.length} failed: ${r.errors[0]!.error}` });
      } else {
        setNotice({ tone: 'info', text: `${payload.op === 'move' ? 'Moved' : 'Deleted'} ${r.done} ${r.done === 1 ? 'item' : 'items'}.` });
      }
      setSelected(new Set());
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
          <button type="button" className="btn" onClick={() => folderInput.current?.click()}>
            <IconUpload />
            Upload folder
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
              if (e.target.files?.length) {
                transfers.enqueueUploads(Array.from(e.target.files).map((file) => ({ file, dir: path })));
              }
              e.target.value = '';
            }}
          />
          <input
            ref={folderInput}
            type="file"
            multiple
            hidden
            {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
            onChange={(e) => {
              if (e.target.files?.length) {
                const entriesIn = Array.from(e.target.files).map((file) => {
                  const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath ?? '';
                  const sub = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
                  return { file, dir: joinRel(path, sub), ensureDirs: Boolean(sub) };
                });
                transfers.enqueueUploads(entriesIn);
              }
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

      {selectedPaths.length > 0 ? (
        <div className="bulk-bar" role="region" aria-label="Bulk actions">
          <label className="check">
            <input type="checkbox" className="file-check" checked={allSelected} onChange={toggleAll} />
            <span className="num small">{selectedPaths.length} selected</span>
          </label>
          <span className="spacer" />
          <div className="row-wrap">
            <button
              type="button"
              className="btn"
              onClick={() => void transfers.startZipDownload(selectedPaths)}
            >
              <IconDownload width={16} height={16} />
              Download as ZIP
            </button>
            <button type="button" className="btn" onClick={() => setBulkMoveOpen(true)}>
              <IconMove width={16} height={16} />
              Move
            </button>
            <button type="button" className="btn btn-danger" onClick={() => setBulkDeleteOpen(true)}>
              <IconTrash width={16} height={16} />
              Delete
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setSelected(new Set())}>
              Clear selection
            </button>
          </div>
        </div>
      ) : null}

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
              Drop files or folders here or use Upload. Large files are sent in 4 MB resumable chunks.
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
            <li className="file-row-select" style={{ minHeight: 36, background: 'var(--surface-sunk)' }}>
              <input
                type="checkbox"
                className="file-check"
                aria-label="Select all items"
                checked={allSelected}
                onChange={toggleAll}
              />
              <span className="xsmall muted">Name</span>
              <span className="c-wide xsmall muted r">Size</span>
              <span className="c-wide xsmall muted">Modified</span>
              <span />
            </li>
            {(visibleList ?? []).map((e) => (
              <FileRow
                key={e.path}
                e={e}
                checked={selected.has(e.path)}
                showPath={!!results}
                onToggle={toggleOne}
                onOpen={open}
                onActions={setActions}
              />
            ))}
            {hasMore ? (
              <li ref={sentinelRef} className="list-row justify-start">
                <button
                  type="button"
                  className="btn"
                  onClick={() => setVisibleLimit((prev) => ({ key: listKey, n: (prev.key === listKey ? prev.n : FILE_PAGE_SIZE) + FILE_PAGE_SIZE }))}
                >
                  Show more items ({list!.length - shownLimit} remaining)
                </button>
              </li>
            ) : null}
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
            ) : (
              <button
                type="button"
                className="btn justify-start"
                onClick={() => {
                  const p = actions.path;
                  const n = actions.name;
                  setActions(null);
                  void transfers.startZipDownload([p], n);
                }}
              >
                <IconDownload />
                Download as ZIP
              </button>
            )}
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
      <BulkMoveDialog
        open={bulkMoveOpen}
        count={selectedPaths.length}
        initialDir={path}
        excludePaths={selectedPaths}
        onClose={() => setBulkMoveOpen(false)}
        onMove={async (dest) => (await bulkOp({ op: 'move', paths: selectedPaths, dest })) && setBulkMoveOpen(false)}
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
      <ConfirmDialog
        open={bulkDeleteOpen}
        title={`Delete ${selectedPaths.length} ${selectedPaths.length === 1 ? 'item' : 'items'}`}
        body={<>Delete the {selectedPaths.length} selected items and any contents inside folders? This cannot be undone.</>}
        confirmLabel="Delete"
        danger
        onClose={() => setBulkDeleteOpen(false)}
        onConfirm={async () => {
          await bulkOp({ op: 'delete', paths: selectedPaths });
          setBulkDeleteOpen(false);
        }}
      />
    </div>
  );
}
