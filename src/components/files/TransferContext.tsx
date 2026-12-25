'use client';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { StorageDestination } from '@/lib/destinations';
import { apiFetch, ApiError } from '../client';
import { recordRecentDestination } from './recent';

export type TransferStatus = 'queued' | 'uploading' | 'downloading' | 'done' | 'error' | 'canceled';

export type TransferItem = {
  key: string;
  kind: 'upload' | 'download';
  name: string;
  rootId: string;
  rootLabel: string;
  dir: string;
  size: number;
  sent: number;
  /** Live throughput in bytes/sec. */
  speedBps: number;
  status: TransferStatus;
  error?: string;
  conflict?: boolean;
  overwrite?: boolean;
  ensureDirs?: boolean;
  uploadId?: string;
  file?: File;
};

export type UploadEntryInput = {
  file: File;
  /** Target directory relative to the selected destination root (includes nested folder drop subdirs). */
  dir: string;
  rootId?: string;
  rootLabel?: string;
  ensureDirs?: boolean;
};

export type PendingDropEntry = {
  file: File;
  subDir: string;
};

export type PickerRequest = {
  initialRootId: string;
  initialDir: string;
  mode: 'files' | 'folder' | 'confirm' | 'retarget';
  pendingEntries?: PendingDropEntry[];
  retargetKey?: string;
  onSelected?: (rootId: string, dir: string) => void;
};

type TransferCtx = {
  items: TransferItem[];
  collapsed: boolean;
  setCollapsed: (v: boolean) => void;
  destinations: StorageDestination[];
  destinationsLoading: boolean;
  refreshDestinations: () => Promise<StorageDestination[]>;
  seedDestinations: (list: StorageDestination[]) => void;
  picker: PickerRequest | null;
  openPicker: (req: PickerRequest) => void;
  closePicker: () => void;
  retargetUpload: (key: string, rootId: string, rootLabel: string, dir: string) => void;
  enqueueUploads: (entries: UploadEntryInput[]) => void;
  startZipDownload: (paths: string[], name?: string, rootId?: string) => Promise<void>;
  cancel: (key: string) => void;
  retry: (key: string) => void;
  replace: (key: string) => void;
  clear: () => void;
  subscribeDone: (cb: () => void) => () => void;
};

const Ctx = createContext<TransferCtx>({
  items: [],
  collapsed: false,
  setCollapsed: () => undefined,
  destinations: [],
  destinationsLoading: false,
  refreshDestinations: async () => [],
  seedDestinations: () => undefined,
  picker: null,
  openPicker: () => undefined,
  closePicker: () => undefined,
  retargetUpload: () => undefined,
  enqueueUploads: () => undefined,
  startZipDownload: async () => undefined,
  cancel: () => undefined,
  retry: () => undefined,
  replace: () => undefined,
  clear: () => undefined,
  subscribeDone: () => () => undefined,
});

function parseFilename(disposition: string | null, fallback: string): string {
  const m = /filename="?([^";]+)"?/i.exec(disposition ?? '');
  return m?.[1]?.trim() || fallback;
}

/** Global persistent transfer queue (uploads + streaming ZIP downloads) and destination picker state. */
export function TransferProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<TransferItem[]>([]);
  const [collapsed, setCollapsed] = useState(false);
  const [destinations, setDestinations] = useState<StorageDestination[]>([]);
  const [destinationsLoading, setDestinationsLoading] = useState(false);
  const [picker, setPicker] = useState<PickerRequest | null>(null);
  const running = useRef(false);
  const canceled = useRef(new Set<string>());
  const aborters = useRef(new Map<string, AbortController>());
  const itemsRef = useRef(items);
  const destinationsRef = useRef(destinations);
  const listeners = useRef(new Set<() => void>());

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    destinationsRef.current = destinations;
  }, [destinations]);

  const notifyDone = useCallback(() => {
    for (const cb of listeners.current) cb();
  }, []);

  const subscribeDone = useCallback((cb: () => void) => {
    listeners.current.add(cb);
    return () => {
      listeners.current.delete(cb);
    };
  }, []);

  const refreshDestinations = useCallback(async (): Promise<StorageDestination[]> => {
    setDestinationsLoading(true);
    try {
      const res = await apiFetch<{ destinations: StorageDestination[] }>('/api/files/destinations');
      setDestinations(res.destinations);
      return res.destinations;
    } catch {
      return destinationsRef.current;
    } finally {
      setDestinationsLoading(false);
    }
  }, []);

  const seedDestinations = useCallback((list: StorageDestination[]) => {
    if (!list.length) return;
    setDestinations(list);
  }, []);

  const openPicker = useCallback((req: PickerRequest) => {
    setPicker(req);
  }, []);

  const closePicker = useCallback(() => {
    setPicker(null);
  }, []);

  const patch = useCallback((key: string, p: Partial<TransferItem>) => {
    setItems((cur) => cur.map((i) => (i.key === key ? { ...i, ...p } : i)));
  }, []);

  const runOneUpload = useCallback(
    async (it: TransferItem) => {
      const file = it.file;
      if (!file) return;
      patch(it.key, { status: 'uploading', error: undefined, conflict: false, speedBps: 0 });
      let id = it.uploadId;
      let startOff = 0;
      let chunkSize = 4 * 1024 * 1024;
      let keepPartOnError = false;

      try {
        // Resumable retry: re-check existing server offset before starting over.
        if (id) {
          try {
            const st = await apiFetch<{ id: string; size: number; received: number; chunkSize: number; rootId?: string }>(`/api/files/upload/${id}`);
            if (st.size === file.size && (st.rootId ?? 'default') === it.rootId) {
              startOff = Math.min(st.received, file.size);
              chunkSize = st.chunkSize;
              patch(it.key, { sent: startOff });
            } else {
              id = undefined;
            }
          } catch {
            id = undefined;
          }
        }

        if (!id) {
          const init = await apiFetch<{ id: string; chunkSize: number }>('/api/files/upload', {
            method: 'POST',
            json: {
              root: it.rootId,
              dir: it.dir,
              name: file.name,
              size: file.size,
              overwrite: Boolean(it.overwrite),
              ensureDirs: Boolean(it.ensureDirs),
            },
          });
          id = init.id;
          chunkSize = init.chunkSize;
          patch(it.key, { uploadId: id, sent: 0 });
        }

        const startedAt = Date.now();
        let sentThisSession = 0;

        for (let off = startOff; off < file.size; off += chunkSize) {
          if (canceled.current.has(it.key)) throw new Error('canceled');
          const chunk = file.slice(off, off + chunkSize);
          let attempt = 0;
          for (;;) {
            try {
              const res = await fetch(`/api/files/upload/${id}?offset=${off}`, {
                method: 'PUT',
                body: chunk,
                headers: { 'content-type': 'application/octet-stream' },
              });
              if (!res.ok) {
                const b = (await res.json().catch(() => ({}))) as { error?: string };
                throw new ApiError(b.error || `Chunk failed (${res.status})`, res.status);
              }
              break;
            } catch (e) {
              if (e instanceof ApiError && e.status < 500) throw e;
              if (++attempt >= 3) {
                keepPartOnError = true; // preserve .part on server for resumable retry
                throw e;
              }
              await new Promise((r) => setTimeout(r, 500 * attempt));
            }
          }
          sentThisSession += chunk.size;
          const elapsedSec = Math.max(0.05, (Date.now() - startedAt) / 1000);
          patch(it.key, { sent: Math.min(file.size, off + chunk.size), speedBps: sentThisSession / elapsedSec });
        }

        await apiFetch(`/api/files/upload/${id}/complete`, {
          method: 'POST',
          json: { overwrite: Boolean(it.overwrite) },
        });
        patch(it.key, { status: 'done', sent: file.size, speedBps: 0 });
      } catch (e) {
        const msg = (e as Error).message;
        const isCancel = msg === 'canceled';
        if (id && (isCancel || !keepPartOnError)) {
          void fetch(`/api/files/upload/${id}`, { method: 'DELETE' }).catch(() => undefined);
        }
        if (isCancel) {
          patch(it.key, { status: 'canceled', speedBps: 0, uploadId: undefined });
        } else {
          patch(it.key, {
            status: 'error',
            error: msg,
            conflict: e instanceof ApiError && e.status === 409 && /exists/i.test(msg),
            speedBps: 0,
            uploadId: keepPartOnError ? id : undefined,
          });
        }
      }
    },
    [patch],
  );

  const pump = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      for (;;) {
        const next = itemsRef.current.find((i) => i.kind === 'upload' && i.status === 'queued');
        if (!next) break;
        await runOneUpload(next);
        await new Promise((r) => setTimeout(r, 0));
      }
    } finally {
      running.current = false;
      notifyDone();
    }
  }, [runOneUpload, notifyDone]);

  useEffect(() => {
    if (items.some((i) => i.kind === 'upload' && i.status === 'queued')) {
      void pump();
    }
  }, [items, pump]);

  const enqueueUploads = useCallback((entries: UploadEntryInput[]) => {
    if (!entries.length) return;
    const first = entries[0]!;
    const firstRootId = first.rootId || 'default';
    const knownLabel = destinationsRef.current.find((d) => d.id === firstRootId)?.label;
    const firstRootLabel = first.rootLabel || knownLabel || 'Storage';
    recordRecentDestination({ rootId: firstRootId, rootLabel: firstRootLabel, dir: first.dir });
    setCollapsed(false);
    setItems((cur) => [
      ...cur.filter((i) => i.status !== 'done' && i.status !== 'canceled'),
      ...entries.map((entry, n) => {
        const rootId = entry.rootId || 'default';
        const rootLabel = entry.rootLabel || destinationsRef.current.find((d) => d.id === rootId)?.label || 'Storage';
        return {
          key: `up-${Date.now()}-${n}-${rootId}:${entry.dir}/${entry.file.name}`,
          kind: 'upload' as const,
          name: entry.file.name,
          rootId,
          rootLabel,
          dir: entry.dir,
          size: entry.file.size,
          sent: 0,
          speedBps: 0,
          status: 'queued' as const,
          ensureDirs: entry.ensureDirs,
          file: entry.file,
        };
      }),
    ]);
  }, []);

  const retargetUpload = useCallback((key: string, rootId: string, rootLabel: string, dir: string) => {
    canceled.current.delete(key);
    recordRecentDestination({ rootId, rootLabel, dir });
    setItems((cur) =>
      cur.map((i) =>
        i.key === key && i.kind === 'upload'
          ? {
              ...i,
              rootId,
              rootLabel,
              dir,
              status: 'queued',
              error: undefined,
              conflict: false,
              overwrite: false,
              uploadId: undefined,
              sent: 0,
            }
          : i,
      ),
    );
  }, []);

  const startZipDownload = useCallback(
    async (paths: string[], name?: string, rootId = 'default') => {
      if (!paths.length) return;
      const key = `dl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const fallbackName = name || (paths.length === 1 ? `${paths[0]!.split('/').pop() || 'files'}.zip` : 'labpal-files.zip');
      const rootLabel = destinationsRef.current.find((d) => d.id === rootId)?.label || 'Storage';
      const controller = new AbortController();
      aborters.current.set(key, controller);
      setCollapsed(false);
      setItems((cur) => [
        ...cur.filter((i) => i.status !== 'done' && i.status !== 'canceled'),
        { key, kind: 'download', name: fallbackName, rootId, rootLabel, dir: '', size: 0, sent: 0, speedBps: 0, status: 'downloading' },
      ]);
      const startedAt = Date.now();
      try {
        const res = await fetch('/api/files/download-zip', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            ...(rootId && rootId !== 'default' ? { root: rootId } : {}),
            paths,
            ...(name ? { name } : {}),
          }),
          signal: controller.signal,
        });
        if (!res.ok) {
          const b = (await res.json().catch(() => ({}))) as { error?: string };
          throw new ApiError(b.error || `Download failed (${res.status})`, res.status);
        }
        const filename = parseFilename(res.headers.get('content-disposition'), fallbackName);
        patch(key, { name: filename });
        if (!res.body) throw new Error('Empty response stream');
        const reader = res.body.getReader();
        const chunks: Uint8Array<ArrayBuffer>[] = [];
        let got = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(new Uint8Array(value));
          got += value.byteLength;
          const elapsedSec = Math.max(0.05, (Date.now() - startedAt) / 1000);
          patch(key, { sent: got, size: got, speedBps: got / elapsedSec });
        }
        const blob = new Blob(chunks, { type: 'application/zip' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
        patch(key, { status: 'done', sent: got, size: got, speedBps: 0 });
      } catch (e) {
        if ((e as Error).name === 'AbortError') patch(key, { status: 'canceled', speedBps: 0 });
        else patch(key, { status: 'error', error: (e as Error).message, speedBps: 0 });
      } finally {
        aborters.current.delete(key);
      }
    },
    [patch],
  );

  const cancel = useCallback((key: string) => {
    canceled.current.add(key);
    const ac = aborters.current.get(key);
    if (ac) ac.abort();
    setItems((cur) => cur.map((i) => (i.key === key && (i.status === 'queued' || i.status === 'downloading') ? { ...i, status: 'canceled', speedBps: 0 } : i)));
  }, []);

  const retry = useCallback((key: string) => {
    canceled.current.delete(key);
    setItems((cur) => cur.map((i) => (i.key === key && i.kind === 'upload' ? { ...i, status: 'queued', error: undefined, conflict: false } : i)));
  }, []);

  const replace = useCallback((key: string) => {
    canceled.current.delete(key);
    setItems((cur) => cur.map((i) => (i.key === key && i.kind === 'upload' ? { ...i, status: 'queued', overwrite: true, error: undefined, conflict: false, uploadId: undefined, sent: 0 } : i)));
  }, []);

  const clear = useCallback(() => {
    setItems((cur) => cur.filter((i) => i.status === 'uploading' || i.status === 'queued' || i.status === 'downloading'));
  }, []);

  return (
    <Ctx.Provider
      value={{
        items,
        collapsed,
        setCollapsed,
        destinations,
        destinationsLoading,
        refreshDestinations,
        seedDestinations,
        picker,
        openPicker,
        closePicker,
        retargetUpload,
        enqueueUploads,
        startZipDownload,
        cancel,
        retry,
        replace,
        clear,
        subscribeDone,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export function useTransfers() {
  return useContext(Ctx);
}
