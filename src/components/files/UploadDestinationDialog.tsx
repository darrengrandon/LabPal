'use client';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  destinationBlockReason,
  formatDestinationPath,
  type StorageDestination,
} from '@/lib/destinations';
import { bytesStr } from '@/lib/format';
import type { FileEntry } from '@/lib/types';
import { apiFetch } from '../client';
import {
  IconArrowUp,
  IconDown,
  IconFolder,
  IconFolderPlus,
  IconRefresh,
  IconUp,
  IconUpload,
  IconWarn,
} from '../icons';
import { Dialog, Notice, Skeleton } from '../ui';
import { parentOf } from './paths';
import { useRecentDestinations } from './recent';
import { useTransfers } from './TransferContext';

function joinRel(base: string, sub: string): string {
  return [base, sub].filter(Boolean).join('/');
}

function kindText(kind: StorageDestination['kind']): string {
  if (kind === 'primary') return 'Primary';
  if (kind === 'dock') return 'USB / Dock';
  return 'Configured';
}

function DestStatus({ d }: { d: StorageDestination }) {
  if (!d.mounted) {
    return (
      <span className="status dest-status" data-s="down">
        <IconDown />
        <span>Unmounted</span>
      </span>
    );
  }
  if (!d.writable) {
    return (
      <span className="status dest-status" data-s="degraded">
        <IconWarn />
        <span>Read-only</span>
      </span>
    );
  }
  return (
    <span className="status dest-status" data-s="up">
      <IconUp />
      <span className="num">{d.freeBytes !== null ? `${bytesStr(d.freeBytes)} free` : 'Writable'}</span>
    </span>
  );
}

/**
 * Explicit Upload Destination Picker modal.
 * Shows all allowlisted storage roots and mounted USB docks with writable/read-only/unmounted
 * status, free space, recent destinations, folder browsing, and inline folder creation.
 */
export function UploadDestinationDialog() {
  const {
    picker,
    closePicker,
    destinations,
    destinationsLoading,
    refreshDestinations,
    enqueueUploads,
    retargetUpload,
  } = useTransfers();
  const recent = useRecentDestinations();

  const [rootId, setRootId] = useState('default');
  const [dir, setDir] = useState('');
  const [folderState, setFolderState] = useState<{ key: string; items: FileEntry[]; error: string | null } | null>(null);
  const [mkdirName, setMkdirName] = useState('');
  const [mkdirBusy, setMkdirBusy] = useState(false);
  const [mkdirErr, setMkdirErr] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const open = Boolean(picker);
  const [lastPicker, setLastPicker] = useState(picker);
  if (picker !== lastPicker) {
    setLastPicker(picker);
    if (picker) {
      setRootId(picker.initialRootId || 'default');
      setDir(picker.initialDir || '');
      setMkdirName('');
      setMkdirErr(null);
      setFolderState(null);
    }
  }

  useEffect(() => {
    if (!open) return;
    void refreshDestinations();
  }, [open, refreshDestinations]);

  const activeDest = useMemo(() => {
    if (!destinations.length) return null;
    return destinations.find((d) => d.id === rootId) ?? destinations[0] ?? null;
  }, [destinations, rootId]);

  const activeRootId = activeDest?.id ?? rootId;
  const blockReason = destinationBlockReason(activeDest);
  const canUpload = Boolean(activeDest && activeDest.mounted && activeDest.writable && !blockReason);
  const listKey = open && activeDest?.mounted ? `${activeRootId}\n${dir}\n${reloadKey}` : '';

  useEffect(() => {
    if (!listKey) return;
    const ac = new AbortController();
    const qs = new URLSearchParams({ path: dir });
    if (activeRootId && activeRootId !== 'default') qs.set('root', activeRootId);
    apiFetch<{ entries: FileEntry[] }>(`/api/files/list?${qs.toString()}`, { signal: ac.signal })
      .then((r) => {
        if (!ac.signal.aborted) {
          setFolderState({
            key: listKey,
            items: r.entries.filter((e) => e.type === 'dir'),
            error: null,
          });
        }
      })
      .catch((e: Error) => {
        if (!ac.signal.aborted) {
          setFolderState({ key: listKey, items: [], error: e.message });
        }
      });
    return () => ac.abort();
  }, [listKey, activeRootId, dir]);

  const currentFolders = folderState && folderState.key === listKey ? folderState : null;
  const visibleRecent = useMemo(() => {
    if (!destinations.length) return [];
    const byId = new Map(destinations.map((d) => [d.id, d] as const));
    return recent.filter((r) => byId.has(r.rootId));
  }, [recent, destinations]);

  async function handleMkdir(e: FormEvent) {
    e.preventDefault();
    const name = mkdirName.trim();
    if (!name || !activeDest || !canUpload) return;
    setMkdirBusy(true);
    setMkdirErr(null);
    try {
      const r = await apiFetch<{ path: string | null }>('/api/files/op', {
        method: 'POST',
        json: { op: 'mkdir', root: activeDest.id, path: dir, name },
      });
      setMkdirName('');
      if (r.path) setDir(r.path);
      setReloadKey((k) => k + 1);
    } catch (err) {
      setMkdirErr((err as Error).message);
    } finally {
      setMkdirBusy(false);
    }
  }

  function handleConfirm() {
    if (!picker || !activeDest || !canUpload) return;
    if (picker.mode === 'confirm' && picker.pendingEntries?.length) {
      enqueueUploads(
        picker.pendingEntries.map((entry) => ({
          file: entry.file,
          rootId: activeDest.id,
          rootLabel: activeDest.label,
          dir: joinRel(dir, entry.subDir),
          ensureDirs: Boolean(entry.subDir),
        })),
      );
      picker.onSelected?.(activeDest.id, dir);
      closePicker();
      return;
    }
    if (picker.mode === 'retarget' && picker.retargetKey) {
      retargetUpload(picker.retargetKey, activeDest.id, activeDest.label, dir);
      picker.onSelected?.(activeDest.id, dir);
      closePicker();
    }
  }

  function handlePickedFiles(files: FileList | null, fromFolderInput: boolean) {
    if (!files?.length || !activeDest || !canUpload) return;
    const entries = Array.from(files).map((file) => {
      const rel = fromFolderInput ? ((file as File & { webkitRelativePath?: string }).webkitRelativePath ?? '') : '';
      const sub = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
      return {
        file,
        rootId: activeDest.id,
        rootLabel: activeDest.label,
        dir: joinRel(dir, sub),
        ensureDirs: Boolean(sub),
      };
    });
    enqueueUploads(entries);
    picker?.onSelected?.(activeDest.id, dir);
    closePicker();
  }

  const pendingCount = picker?.pendingEntries?.length ?? 0;
  const title =
    picker?.mode === 'confirm'
      ? `Upload ${pendingCount} ${pendingCount === 1 ? 'file' : 'files'} to…`
      : picker?.mode === 'retarget'
        ? 'Change upload destination'
        : 'Upload to…';

  const footer = !picker ? null : picker.mode === 'confirm' ? (
    <>
      <button type="button" className="btn" onClick={closePicker}>Cancel</button>
      <button type="button" className="btn btn-primary" disabled={!canUpload} onClick={handleConfirm}>
        <IconUpload width={16} height={16} />
        {`Upload ${pendingCount} ${pendingCount === 1 ? 'file' : 'files'}`}
      </button>
    </>
  ) : picker.mode === 'retarget' ? (
    <>
      <button type="button" className="btn" onClick={closePicker}>Cancel</button>
      <button type="button" className="btn btn-primary" disabled={!canUpload} onClick={handleConfirm}>
        Retry here
      </button>
    </>
  ) : (
    <>
      <button type="button" className="btn" onClick={closePicker}>Cancel</button>
      <button
        type="button"
        className={picker.mode === 'folder' ? 'btn btn-primary' : 'btn'}
        disabled={!canUpload}
        onClick={() => folderInputRef.current?.click()}
      >
        <IconFolder width={16} height={16} />
        Choose folder
      </button>
      <button
        type="button"
        className={picker.mode === 'folder' ? 'btn' : 'btn btn-primary'}
        disabled={!canUpload}
        onClick={() => fileInputRef.current?.click()}
      >
        <IconUpload width={16} height={16} />
        Choose files
      </button>
    </>
  );

  return (
    <Dialog open={open} onClose={closePicker} title={title} wide footer={footer}>
      {picker ? (
        <div className="stack">
          {picker.mode === 'confirm' && picker.pendingEntries?.length ? (
            <div className="dest-pending small">
              <strong>
                {pendingCount} {pendingCount === 1 ? 'item' : 'items'} queued for destination selection
              </strong>
              <span className="muted mono truncate">
                {picker.pendingEntries.slice(0, 3).map((e) => (e.subDir ? `${e.subDir}/${e.file.name}` : e.file.name)).join(', ')}
                {pendingCount > 3 ? ` +${pendingCount - 3} more` : ''}
              </span>
            </div>
          ) : null}

          <section className="stack-sm" aria-label="Accessible places">
            <div className="row">
              <span className="label">Accessible places</span>
              <span className="spacer" />
              <button
                type="button"
                className="btn btn-ghost"
                disabled={destinationsLoading}
                onClick={() => void refreshDestinations()}
              >
                <IconRefresh width={15} height={15} />
                {destinationsLoading ? 'Refreshing…' : 'Refresh'}
              </button>
            </div>
            {!destinations.length ? (
              <div className="panel panel-body"><Skeleton rows={3} height={24} /></div>
            ) : (
              <ul className="list panel dest-list">
                {destinations.map((d) => {
                  const selected = d.id === activeRootId;
                  return (
                    <li key={d.id}>
                      <button
                        type="button"
                        className="list-row dest-row"
                        aria-pressed={selected}
                        onClick={() => {
                          setRootId(d.id);
                          setDir('');
                          setMkdirErr(null);
                        }}
                      >
                        <div className="stack-sm gap-0 grow min-0">
                          <div className="row gap-2">
                            <span className="truncate" style={{ fontWeight: 500 }}>{d.label}</span>
                            <span className="chip">{kindText(d.kind)}</span>
                          </div>
                          <span className="xsmall muted mono truncate">{d.mountPath}</span>
                        </div>
                        <DestStatus d={d} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {visibleRecent.length > 0 ? (
            <section className="stack-sm" aria-label="Recent paths">
              <span className="label">Recent paths</span>
              <div className="row-wrap">
                {visibleRecent.map((r) => {
                  const selected = r.rootId === activeRootId && r.dir === dir;
                  return (
                    <button
                      key={`${r.rootId}:${r.dir}`}
                      type="button"
                      className="btn dest-recent-btn"
                      aria-pressed={selected}
                      onClick={() => {
                        setRootId(r.rootId);
                        setDir(r.dir);
                        setMkdirErr(null);
                      }}
                    >
                      <IconFolder width={15} height={15} />
                      <span className="mono small truncate">{formatDestinationPath(r.rootLabel, r.dir)}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          ) : null}

          <section className="stack-sm" aria-label="Target folder">
            <div className="row-wrap">
              <span className="label">Destination</span>
              <span className="mono small break" data-testid="picker-selected-path">
                {formatDestinationPath(activeDest?.label ?? 'Storage', dir)}
              </span>
            </div>

            {blockReason ? <Notice tone="error">{blockReason}</Notice> : null}

            {activeDest?.mounted ? (
              <div className="stack-sm">
                <ul className="list panel dest-folders">
                  {dir ? (
                    <li>
                      <button type="button" className="list-row" onClick={() => setDir(parentOf(dir))}>
                        <IconArrowUp style={{ color: 'var(--text-muted)' }} />
                        <span className="muted">Up one level</span>
                      </button>
                    </li>
                  ) : null}
                  {currentFolders === null ? (
                    <li className="panel-body"><Skeleton rows={2} height={20} /></li>
                  ) : currentFolders.error ? (
                    <li className="panel-body"><Notice tone="error">{currentFolders.error}</Notice></li>
                  ) : currentFolders.items.length === 0 ? (
                    <li className="list-row small muted">No subfolders here</li>
                  ) : (
                    currentFolders.items.map((f) => (
                      <li key={f.path}>
                        <button type="button" className="list-row" onClick={() => setDir(f.path)}>
                          <IconFolder style={{ color: 'var(--text-muted)' }} />
                          <span className="truncate">{f.name}</span>
                        </button>
                      </li>
                    ))
                  )}
                </ul>

                {canUpload ? (
                  <form className="dest-mkdir-row" onSubmit={(e) => void handleMkdir(e)}>
                    <label htmlFor="picker-mkdir" className="sr-only">New folder name in this location</label>
                    <input
                      id="picker-mkdir"
                      className="input grow"
                      placeholder="New folder in this location"
                      maxLength={255}
                      value={mkdirName}
                      onChange={(e) => setMkdirName(e.target.value)}
                    />
                    <button type="submit" className="btn" disabled={mkdirBusy || !mkdirName.trim()}>
                      <IconFolderPlus width={16} height={16} />
                      {mkdirBusy ? 'Creating…' : 'Create folder'}
                    </button>
                  </form>
                ) : null}
                {mkdirErr ? <span className="error-text">{mkdirErr}</span> : null}
              </div>
            ) : null}
          </section>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            hidden
            data-testid="picker-file-input"
            onChange={(e) => {
              handlePickedFiles(e.target.files, false);
              e.target.value = '';
            }}
          />
          <input
            ref={folderInputRef}
            type="file"
            multiple
            hidden
            {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
            onChange={(e) => {
              handlePickedFiles(e.target.files, true);
              e.target.value = '';
            }}
          />
        </div>
      ) : null}
    </Dialog>
  );
}
