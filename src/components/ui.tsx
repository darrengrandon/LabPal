'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import { IconClock, IconClose, IconDown, IconInfo, IconPause, IconUp, IconWarn, IconWrench } from './icons';

export type StatusKind = 'up' | 'degraded' | 'down' | 'pending' | 'maintenance' | 'paused' | 'unknown';

const STATUS: Record<StatusKind, { label: string; Icon: typeof IconUp }> = {
  up: { label: 'Up', Icon: IconUp },
  degraded: { label: 'Degraded', Icon: IconWarn },
  down: { label: 'Down', Icon: IconDown },
  pending: { label: 'Pending', Icon: IconClock },
  maintenance: { label: 'Maintenance', Icon: IconWrench },
  paused: { label: 'Paused', Icon: IconPause },
  unknown: { label: 'Unknown', Icon: IconClock },
};

/** Status is always icon + text, never color only. */
export function StatusLabel({ s, label, className }: { s: StatusKind; label?: string; className?: string }) {
  const { label: l, Icon } = STATUS[s] ?? STATUS.unknown;
  return (
    <span className={`status ${className ?? ''}`} data-s={s}>
      <Icon />
      <span>{label ?? l}</span>
    </span>
  );
}

export function Stat({ label, value, unit, children }: { label: string; value: ReactNode; unit?: string; children?: ReactNode }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className="stat-value">
        {value}
        {unit ? <span className="stat-unit">{unit}</span> : null}
      </span>
      {children}
    </div>
  );
}

export function Meter({ value, label }: { value: number; label: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="meter" data-level={v>= 90 ? 'crit' : v>= 75 ? 'high' : 'ok'} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v)}>
      <span style={{ transform: `scaleX(${v / 100})` }} />
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {children ? <p>{children}</p> : null}
      {action}
    </div>
  );
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'error'; children: ReactNode }) {
  const Icon = tone === 'error' ? IconDown : tone === 'warn' ? IconWarn : IconInfo;
  return (
    <div className="notice" data-tone={tone} role={tone === 'error' ? 'alert' : 'status'}>
      <Icon />
      <div>{children}</div>
    </div>
  );
}

export function Skeleton({ rows = 4, height = 20 }: { rows?: number; height?: number }) {
  return (
    <div className="stack-sm" role="status" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} className="skel" style={{ height, width: `${92 - ((i * 17) % 30)}%` }} />
      ))}
    </div>
  );
}

/** Native <dialog> with focus trap, Esc to close, and focus restore. */
export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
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
      className="dialog"
      style={wide ? { width: 'min(860px, calc(100vw - 32px))' } : undefined}
      aria-labelledby="dlg-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
   >
      {open ? (
        <>
          <div className="dialog-head">
            <h2 id="dlg-title" className="truncate" style={{ fontSize: 'var(--fs-md)' }}>
              {title}
            </h2>
            <span className="spacer" />
            <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close dialog">
              <IconClose />
            </button>
          </div>
          <div className="dialog-body">{children}</div>
          {footer ? <div className="dialog-foot">{footer}</div> : null}
        </>
      ) : null}
    </dialog>
  );
}

export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  danger,
  busy,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  body: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={onConfirm} disabled={busy}>
            {busy ? 'Working…' : confirmLabel}
          </button>
        </>
      }
   >
      <div className="small">{body}</div>
    </Dialog>
  );
}

export function Field({ label, error, hint, children, htmlFor }: { label: string; error?: string; hint?: string; children: ReactNode; htmlFor: string }) {
  return (
    <div className="field">
      <label className="label" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {error ? (
        <span className="error-text" id={`${htmlFor}-err`}>
          {error}
        </span>
      ) : hint ? (
        <span className="hint" id={`${htmlFor}-hint`}>
          {hint}
        </span>
      ) : null}
    </div>
  );
}

/** Horizontally scrollable table container; focusable so keyboard users can scroll it. */
export function TableWrap({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="table-wrap" role="region" aria-label={label} tabIndex={0}>
      {children}
    </div>
  );
}
