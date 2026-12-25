'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { apiFetch, usePoll } from './client';
import { LocalTime } from './LocalTime';
import { Empty, Notice } from './ui';
import { IconBell, IconClose, IconDown, IconInfo, IconPin, IconWarn } from './icons';

export type InboxItem = {
  id: number;
  severity: 'info' | 'warn' | 'error';
  title: string;
  message: string;
  sourceType: 'monitor' | 'host' | 'push' | 'system';
  sourceId: string;
  read: boolean;
  pinned: boolean;
  dismissed: boolean;
  createdAt: number;
};

export type InboxSummaryData = { unreadCount: number; pinned: InboxItem[] };
type InboxData = { items: InboxItem[]; unreadCount: number; pinned: InboxItem[] };
type InboxFilter = 'all' | 'unread' | 'pinned';

type InboxCtx = {
  unreadCount: number;
  pinned: InboxItem[];
  open: boolean;
  setOpen: (v: boolean) => void;
  refresh: () => Promise<void>;
  dismissPinned: (id: number) => Promise<void>;
};

const Ctx = createContext<InboxCtx>({
  unreadCount: 0,
  pinned: [],
  open: false,
  setOpen: () => undefined,
  refresh: async () => undefined,
  dismissPinned: async () => undefined,
});

const SEV_ICON = { info: IconInfo, warn: IconWarn, error: IconDown } as const;
const SEV_LABEL = { info: 'Info', warn: 'Warning', error: 'Error' } as const;

export function InboxProvider({ children, initial }: { children: ReactNode; initial?: InboxSummaryData }) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<InboxFilter>('all');
  const [err, setErr] = useState<string | null>(null);
  const initialData: InboxData | undefined = useMemo(
    () => (initial ? { items: [], unreadCount: initial.unreadCount, pinned: initial.pinned } : undefined),
    // Initial SSR snapshot is only used once to seed the summary poll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const pollUrl = open ? `/api/inbox?filter=${filter}` : '/api/inbox?summary=1';
  const poll = usePoll<InboxData>(pollUrl, 15_000, initialData);
  const closeRef = useRef<HTMLButtonElement>(null);

  const unreadCount = poll.data?.unreadCount ?? initial?.unreadCount ?? 0;
  const pinned = useMemo(() => poll.data?.pinned ?? initial?.pinned ?? [], [poll.data?.pinned, initial?.pinned]);
  const items = poll.data?.items ?? [];

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const patchItem = useCallback(
    async (id: number, patch: { read?: boolean; pinned?: boolean; dismissed?: boolean }) => {
      setErr(null);
      try {
        await apiFetch(`/api/inbox/${id}`, { method: 'PATCH', json: patch });
        await poll.refresh();
      } catch (e) {
        setErr((e as Error).message);
      }
    },
    [poll],
  );

  const markAllRead = useCallback(async () => {
    setErr(null);
    try {
      await apiFetch('/api/inbox/read-all', { method: 'POST' });
      await poll.refresh();
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [poll]);

  const dismissPinned = useCallback(
    async (id: number) => {
      await patchItem(id, { pinned: false });
    },
    [patchItem],
  );

  const ctxValue = useMemo<InboxCtx>(
    () => ({ unreadCount, pinned, open, setOpen, refresh: poll.refresh, dismissPinned }),
    [unreadCount, pinned, open, poll.refresh, dismissPinned],
  );

  return (
    <Ctx.Provider value={ctxValue}>
      {children}
      {open ? <div className="drawer-backdrop" aria-hidden="true" onClick={() => setOpen(false)} /> : null}
      <aside
        className="drawer drawer-global"
        data-open={open}
        aria-label="Notifications"
        aria-hidden={!open}
        inert={!open}
      >
        <div className="panel-head" style={{ minHeight: 56 }}>
          <h2 style={{ fontSize: 'var(--fs-md)' }}>Notifications</h2>
          {unreadCount > 0 ? <span className="chip num">{unreadCount} unread</span> : null}
          <span className="spacer" />
          <button ref={closeRef} type="button" className="btn btn-ghost btn-icon" onClick={() => setOpen(false)} aria-label="Close notifications">
            <IconClose />
          </button>
        </div>

        {open ? (
          <div className="drawer-scroll" tabIndex={0}>
            <div className="row-wrap">
              <div className="seg" role="group" aria-label="Filter notifications">
                {(['all', 'unread', 'pinned'] as const).map((f) => (
                  <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                    {f === 'all' ? 'All' : f === 'unread' ? 'Unread' : 'Pinned'}
                  </button>
                ))}
              </div>
              <span className="spacer" />
              <button type="button" className="btn btn-ghost" disabled={unreadCount === 0} onClick={() => void markAllRead()}>
                Mark all read
              </button>
            </div>

            {err ? <Notice tone="error">{err}</Notice> : null}
            {poll.error ? <Notice tone="error">{poll.error}</Notice> : null}

            {items.length === 0 ? (
              <Empty title={filter === 'pinned' ? 'No pinned notifications' : filter === 'unread' ? 'All caught up' : 'No notifications'}>
                {filter === 'pinned' ? 'Pin an alert to keep it at the top of the dashboard.' : 'Monitor alerts, host outages, and test pings appear here.'}
              </Empty>
            ) : (
              <ul className="list panel" aria-label="Notification items">
                {items.map((it) => {
                  const Icon = SEV_ICON[it.severity];
                  return (
                    <li key={it.id} className="inbox-item" data-unread={it.read ? undefined : 'true'}>
                      <div className="stack-sm gap-1 min-0 grow">
                        <div className="row-wrap">
                          <span className="lvl" data-l={it.severity}>
                            <Icon width={14} height={14} />
                            {SEV_LABEL[it.severity]}
                          </span>
                          {it.pinned ? <span className="chip">Pinned</span> : null}
                          <span className="spacer" />
                          <LocalTime ts={it.createdAt} className="xsmall muted num" />
                        </div>
                        <strong className="small break">{it.title}</strong>
                        {it.message ? <p className="xsmall muted break">{it.message}</p> : null}
                        <div className="row-wrap">
                          {!it.read ? (
                            <button type="button" className="btn btn-ghost" onClick={() => void patchItem(it.id, { read: true })}>
                              Mark read
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className="btn btn-ghost"
                            aria-pressed={it.pinned}
                            onClick={() => void patchItem(it.id, { pinned: !it.pinned })}
                          >
                            <IconPin width={14} height={14} />
                            {it.pinned ? 'Unpin' : 'Pin'}
                          </button>
                          <button type="button" className="btn btn-ghost" onClick={() => void patchItem(it.id, { dismissed: true })}>
                            Dismiss
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ) : null}
      </aside>
    </Ctx.Provider>
  );
}

export function NotificationTrigger({ withLabel }: { withLabel?: boolean }) {
  const { unreadCount, open, setOpen } = useContext(Ctx);
  const countText = unreadCount > 99 ? '99+' : String(unreadCount);
  return (
    <button
      type="button"
      className={withLabel ? 'btn btn-ghost nav-btn' : 'btn btn-ghost btn-icon inbox-trigger'}
      aria-expanded={open}
      onClick={() => setOpen(!open)}
    >
      <IconBell />
      {withLabel ? (
        <span className="grow" style={{ textAlign: 'left' }}>Notifications</span>
      ) : (
        <span className="sr-only">Notifications</span>
      )}
      {unreadCount > 0 ? (
        <span className="inbox-count num">
          {countText}
          <span className="sr-only"> unread</span>
        </span>
      ) : null}
    </button>
  );
}

export function PinnedBanner() {
  const { pinned, dismissPinned, setOpen } = useContext(Ctx);
  if (pinned.length === 0) return null;
  const top = pinned[0]!;
  const Icon = SEV_ICON[top.severity];
  return (
    <section className="pinned-banner" aria-label="Pinned notification">
      <Icon width={16} height={16} className="pinned-icon" data-l={top.severity} />
      <button type="button" className="pinned-text" onClick={() => setOpen(true)}>
        <strong className="truncate">{top.title}</strong>
        {top.message ? <span className="small muted truncate">{top.message}</span> : null}
        {pinned.length > 1 ? <span className="xsmall muted num">+{pinned.length - 1} more</span> : null}
      </button>
      <button
        type="button"
        className="btn btn-ghost btn-icon"
        aria-label="Unpin banner notification"
        onClick={() => void dismissPinned(top.id)}
      >
        <IconClose width={16} height={16} />
      </button>
    </section>
  );
}
