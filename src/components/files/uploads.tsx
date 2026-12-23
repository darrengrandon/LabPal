'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { bytesStr } from '@/lib/format';
import { apiFetch, ApiError } from '../client';
import { IconClose } from '../icons';

type Item = {
  key: string;
  file: File;
  dir: string;
  sent: number;
  status: 'queued' | 'uploading' | 'done' | 'error' | 'canceled';
  error?: string;
  conflict?: boolean;
  overwrite?: boolean;
  uploadId?: string;
};

export type UploadState = ReturnType<typeof useUploads>;

/** Sequential chunked uploads: init → PUT chunks at offsets → complete. */
export function useUploads(dir: string, onDone: () => void) {
  const [items, setItems] = useState<Item[]>([]);
  const running = useRef(false);
  const canceled = useRef(new Set<string>());
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const patch = (key: string, p: Partial<Item>) => setItems((cur) => cur.map((i) => (i.key === key ? { ...i, ...p } : i)));

  const runOne = useCallback(async (it: Item) => {
    patch(it.key, { status: 'uploading', sent: 0, error: undefined, conflict: false });
    let id: string | undefined;
    try {
      const init = await apiFetch<{ id: string; chunkSize: number }>('/api/files/upload', { method: 'POST', json: { dir: it.dir, name: it.file.name, size: it.file.size, overwrite: !!it.overwrite } });
      id = init.id;
      patch(it.key, { uploadId: id });
      for (let off = 0; off < it.file.size; off += init.chunkSize) {
        if (canceled.current.has(it.key)) throw new Error('canceled');
        const chunk = it.file.slice(off, off + init.chunkSize);
        let attempt = 0;
        for (;;) {
          try {
            const res = await fetch(`/api/files/upload/${id}?offset=${off}`, { method: 'PUT', body: chunk, headers: { 'content-type': 'application/octet-stream' } });
            if (!res.ok) {
              const b = (await res.json().catch(() => ({}))) as { error?: string };
              throw new ApiError(b.error || `Chunk failed (${res.status})`, res.status);
            }
            break;
          } catch (e) {
            if (++attempt>= 3 || (e instanceof ApiError && e.status < 500)) throw e;
            await new Promise((r) => setTimeout(r, 500 * attempt));
          }
        }
        patch(it.key, { sent: Math.min(it.file.size, off + chunk.size) });
      }
      await apiFetch(`/api/files/upload/${id}/complete`, { method: 'POST', json: { overwrite: !!it.overwrite } });
      patch(it.key, { status: 'done', sent: it.file.size });
    } catch (e) {
      if (id) void fetch(`/api/files/upload/${id}`, { method: 'DELETE' }).catch(() => {});
      if ((e as Error).message === 'canceled') patch(it.key, { status: 'canceled' });
      else patch(it.key, { status: 'error', error: (e as Error).message, conflict: e instanceof ApiError && e.status === 409 });
    }
  }, []);

  const pump = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      for (;;) {
        const next = itemsRef.current.find((i) => i.status === 'queued');
        if (!next) break;
        await runOne(next);
        await new Promise((r) => setTimeout(r, 0));
      }
    } finally {
      running.current = false;
      onDone();
    }
  }, [runOne, onDone]);

  useEffect(() => {
    if (items.some((i) => i.status === 'queued')) void pump();
  }, [items, pump]);

  const add = (files: File[]) =>
    setItems((cur) => [
      ...cur.filter((i) => i.status !== 'done' && i.status !== 'canceled'),
      ...files.map((file, n) => ({ key: `${Date.now()}-${n}-${file.name}`, file, dir, sent: 0, status: 'queued' as const })),
    ]);
  const cancel = (key: string) => {
    canceled.current.add(key);
    setItems((cur) => cur.map((i) => (i.key === key && i.status === 'queued' ? { ...i, status: 'canceled' } : i)));
  };
  const replace = (key: string) => setItems((cur) => cur.map((i) => (i.key === key ? { ...i, status: 'queued', overwrite: true } : i)));
  const clear = () => setItems((cur) => cur.filter((i) => i.status === 'uploading' || i.status === 'queued'));
  return { items, add, cancel, replace, clear };
}

export function UploadPanel({ state }: { state: UploadState }) {
  const { items } = state;
  if (!items.length) return null;
  const total = items.reduce((s, i) => s + i.file.size, 0) || 1;
  const sent = items.reduce((s, i) => s + (i.status === 'done' ? i.file.size : i.sent), 0);
  const active = items.some((i) => i.status === 'uploading' || i.status === 'queued');
  return (
    <section className="panel" aria-label="Uploads">
      <div className="panel-head">
        <h2>{active ? 'Uploading' : 'Uploads'}</h2>
        <span className="num small muted">{Math.round((sent / total) * 100)}%</span>
        <span className="spacer" />
        {!active ? (
          <button type="button" className="btn btn-ghost" onClick={state.clear}>
            Clear
          </button>
        ) : null}
      </div>
      <ul className="list">
        {items.map((i) => {
          const p = i.file.size ? (i.status === 'done' ? 100 : (i.sent / i.file.size) * 100) : i.status === 'done' ? 100 : 0;
          return (
            <li key={i.key} className="list-row" style={{ flexWrap: 'wrap', rowGap: 'var(--s-2)' }}>
              <span className="truncate" style={{ flex: '1 1 160px' }}>{i.file.name}</span>
              <span className="num xsmall muted">{bytesStr(i.file.size)}</span>
              <span className="xsmall" role="status" style={{ minWidth: 72, textAlign: 'right', color: i.status === 'error' ? 'var(--down)' : undefined }}>
                {i.status === 'uploading' ? `${Math.round(p)}%` : i.status === 'queued' ? 'Waiting' : i.status === 'done' ? 'Done' : i.status === 'canceled' ? 'Canceled' : 'Failed'}
              </span>
              {i.status === 'uploading' || i.status === 'queued' ? (
                <button type="button" className="btn btn-ghost btn-icon" aria-label={`Cancel upload of ${i.file.name}`} onClick={() => state.cancel(i.key)}>
                  <IconClose />
                </button>
              ) : null}
              {i.conflict ? (
                <button type="button" className="btn" onClick={() => state.replace(i.key)}>
                  Replace existing
                </button>
              ) : null}
              <div className="progress" style={{ flexBasis: '100%' }} role="progressbar" aria-label={`Upload ${i.file.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p)}>
                <span style={{ width: `${p}%` }} />
              </div>
              {i.error ? <span className="error-text" style={{ flexBasis: '100%' }}>{i.error}</span> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
