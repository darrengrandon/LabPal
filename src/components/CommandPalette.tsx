'use client';
import { useRouter } from 'next/navigation';
import { useDeferredValue, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { ContainerView, FileEntry } from '@/lib/types';
import { containerStatus } from '@/lib/container-status';
import { fileHref, rankPalette, ROUTE_ITEMS, stepIndex, type PaletteItem, type PaletteKind } from '@/lib/palette';
import { apiFetch } from './client';
import { StatusLabel } from './ui';
import { IconBox, IconFile, IconFolder, IconList, IconPulse, IconRack, IconSearch } from './icons';

type PaletteData = {
  hosts: { id: string; name: string; ip: string; model: string; status: 'up' | 'degraded' | 'down' }[];
  monitors: { id: number; name: string; target: string; status: 'pending' | 'up' | 'down' | 'maintenance' | 'paused' }[];
};

const KIND_ICON: Record<PaletteKind, typeof IconRack> = {
  route: IconList,
  device: IconRack,
  monitor: IconPulse,
  container: IconBox,
  file: IconFile,
};

/** Modal command palette. The body mounts only while open, so each opening starts fresh. */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      const prev = document.activeElement as HTMLElement | null;
      d.showModal();
      return () => prev?.focus?.();
    }
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="dialog palette"
      aria-label="Command palette"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      {open ? <PaletteBody onClose={onClose} /> : null}
    </dialog>
  );
}

function PaletteBody({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [data, setData] = useState<PaletteData | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);
  const [containers, setContainers] = useState<ContainerView[]>([]);
  const [files, setFiles] = useState<{ key: string; items: FileEntry[] } | null>(null);
  const [active, setActive] = useState<{ q: string; i: number }>({ q: '', i: 0 });

  useEffect(() => {
    let alive = true;
    apiFetch<PaletteData>('/api/palette')
      .then((d) => alive && setData(d))
      .catch((e: Error) => alive && setDataError(e.message));
    apiFetch<{ containers: ContainerView[] }>('/api/docker')
      .then((d) => alive && setContainers(d.containers))
      .catch(() => {}); // Docker is optional; its page explains why it is unavailable.
    return () => {
      alive = false;
    };
  }, []);

  const fileKey = query.trim().length >= 2 ? query.trim() : '';
  const deferredQuery = useDeferredValue(query);
  useEffect(() => {
    if (!fileKey) return;
    const ac = new AbortController();
    const timer = setTimeout(() => {
      apiFetch<{ results: FileEntry[] }>(`/api/files/search?q=${encodeURIComponent(fileKey)}`, { signal: ac.signal })
        .then((r) => setFiles({ key: fileKey, items: r.results.slice(0, 20) }))
        .catch(() => {
          if (!ac.signal.aborted) setFiles({ key: fileKey, items: [] });
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      ac.abort();
    };
  }, [fileKey]);
  const filesPending = !!fileKey && files?.key !== fileKey;

  const items = useMemo(() => {
    const out: PaletteItem[] = [...ROUTE_ITEMS];
    for (const h of data?.hosts ?? [])
      out.push({ id: `device:${h.id}`, kind: 'device', title: h.name, sub: [h.ip, h.model].filter(Boolean).join(' · '), href: `/?device=${encodeURIComponent(h.id)}`, status: h.status });
    for (const m of data?.monitors ?? [])
      out.push({ id: `monitor:${m.id}`, kind: 'monitor', title: m.name, sub: m.target, href: `/monitors/${m.id}`, status: m.status });
    for (const c of containers)
      out.push({ id: `container:${c.id}`, kind: 'container', title: c.name, sub: c.image, href: `/docker?logs=${encodeURIComponent(c.id)}`, status: containerStatus(c).s });
    if (fileKey && files?.key === fileKey)
      for (const f of files.items)
        out.push({ id: `file:${f.path}`, kind: 'file', title: f.name, sub: f.path, href: fileHref(f.path, f.type === 'dir'), folder: f.type === 'dir' });
    return out;
  }, [data, containers, files, fileKey]);

  const groups = useMemo(() => rankPalette(items, deferredQuery), [items, deferredQuery]);
  const flat = groups.flatMap((g) => g.items);
  const index = active.q === query ? Math.min(active.i, flat.length - 1) : flat.length ? 0 : -1;
  const activeItem = index >= 0 ? flat[index] : undefined;
  const optionId = (i: number) => `palette-opt-${i}`;

  useEffect(() => {
    if (index >= 0) document.getElementById(optionId(index))?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  const go = (item: PaletteItem | undefined) => {
    if (!item) return;
    onClose();
    router.push(item.href);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setActive({ q: query, i: stepIndex(index, e.key === 'ArrowDown' ? 1 : -1, flat.length) });
    } else if (e.key === 'Home' && e.ctrlKey) {
      e.preventDefault();
      setActive({ q: query, i: 0 });
    } else if (e.key === 'End' && e.ctrlKey) {
      e.preventDefault();
      setActive({ q: query, i: flat.length - 1 });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      go(activeItem);
    }
  };

  const offsets = groups.map((_, gi) => groups.slice(0, gi).reduce((sum, g) => sum + g.items.length, 0));
  const loadingItems = !data && !dataError;
  return (
    <>
      <div className="palette-input">
        <IconSearch aria-hidden="true" />
        <input
          className="input"
          role="combobox"
          aria-label="Search pages, devices, monitors, containers and files"
          aria-expanded={flat.length > 0}
          aria-controls="palette-list"
          aria-autocomplete="list"
          aria-activedescendant={activeItem ? optionId(index) : undefined}
          placeholder="Search pages, devices, monitors, containers, files"
          autoComplete="off"
          spellCheck={false}
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
        />
      </div>
      <div id="palette-list" role="listbox" aria-label="Results" className="palette-results" tabIndex={-1} onKeyDown={onKeyDown}>
        {groups.map((g, gi) => (
          <div key={g.kind} role="group" aria-labelledby={`palette-g-${g.kind}`}>
            <div role="presentation" id={`palette-g-${g.kind}`} className="palette-group">
              {g.label}
            </div>
            {g.items.map((item, k) => {
              const i = offsets[gi]! + k;
              const Icon = item.folder ? IconFolder : KIND_ICON[item.kind];
              return (
                <div
                  key={item.id}
                  id={optionId(i)}
                  role="option"
                  aria-selected={i === index}
                  className="palette-option"
                  onMouseMove={() => i !== index && setActive({ q: query, i })}
                  onClick={() => go(item)}
                >
                  <Icon className="palette-icon" />
                  <span className="stack-sm gap-0 min-0 grow">
                    <span className="truncate">{item.title}</span>
                    {item.sub ? <span className="xsmall muted truncate mono">{item.sub}</span> : null}
                  </span>
                  {item.status ? <StatusLabel s={item.status} className="xsmall" /> : null}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div className="palette-foot xsmall muted" role="status">
        {dataError
          ? `Devices and monitors could not be loaded: ${dataError}`
          : loadingItems
            ? 'Loading devices and monitors…'
            : filesPending
              ? 'Searching files…'
              : flat.length === 0
                ? `No matches for “${query.trim()}”`
                : `${flat.length} ${flat.length === 1 ? 'result' : 'results'}`}
        <span className="spacer" />
        <span className="palette-keys" aria-hidden="true">
          <kbd className="kbd">↑</kbd>
          <kbd className="kbd">↓</kbd> move · <kbd className="kbd">Enter</kbd> open · <kbd className="kbd">Esc</kbd> close
        </span>
      </div>
    </>
  );
}
