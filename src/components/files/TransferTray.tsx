'use client';
import { bytesStr } from '@/lib/format';
import { IconArrowDown, IconArrowUp, IconClose } from '../icons';
import { useTransfers } from './TransferContext';

function speedText(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return '';
  const mbps = bps / (1024 * 1024);
  if (mbps >= 0.1) return `${mbps.toFixed(1)} MB/s`;
  return `${Math.max(1, Math.round(bps / 1024))} KB/s`;
}

/**
 * Persistent bottom-right Transfer Queue tray (uploads + streaming ZIP downloads).
 * Preserves `role="region" aria-label="Uploads"` and `progressbar` labels expected by `e2e/files.spec.ts`.
 */
export function TransferTray() {
  const { items, collapsed, setCollapsed, cancel, retry, replace, clear } = useTransfers();
  if (!items.length) return null;

  const active = items.some((i) => i.status === 'uploading' || i.status === 'queued' || i.status === 'downloading');
  const totalBytes = items.reduce((s, i) => s + i.size, 0) || 1;
  const doneBytes = items.reduce((s, i) => s + (i.status === 'done' ? i.size : i.sent), 0);
  const overallPct = Math.min(100, Math.round((doneBytes / totalBytes) * 100));
  const heading = active ? (items.some((i) => i.status === 'downloading') ? 'Transfers' : 'Uploading') : 'Uploads';

  return (
    <section className="panel transfer-tray" aria-label="Uploads">
      <div className="panel-head transfer-head">
        <h2>{heading}</h2>
        <span className="num small muted">{items.length} · {overallPct}%</span>
        <span className="spacer" />
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Expand transfer queue' : 'Collapse transfer queue'}
          onClick={() => setCollapsed(!collapsed)}
        >
          {collapsed ? <IconArrowUp width={16} height={16} /> : <IconArrowDown width={16} height={16} />}
        </button>
        {!active ? (
          <button type="button" className="btn btn-ghost" onClick={clear}>
            Clear
          </button>
        ) : null}
      </div>
      {!collapsed ? (
        <ul className="list transfer-list">
          {items.map((i) => {
            const p = i.size ? (i.status === 'done' ? 100 : (i.sent / i.size) * 100) : i.status === 'done' ? 100 : 0;
            const spd = speedText(i.speedBps);
            const labelText =
              i.status === 'uploading'
                ? `${Math.round(p)}%`
                : i.status === 'downloading'
                  ? 'Zipping'
                  : i.status === 'queued'
                    ? 'Waiting'
                    : i.status === 'done'
                      ? 'Done'
                      : i.status === 'canceled'
                        ? 'Canceled'
                        : 'Failed';
            return (
              <li key={i.key} className="list-row transfer-row">
                <span className="truncate grow" style={{ flexBasis: 140 }}>
                  {i.dir ? `${i.dir}/${i.name}` : i.name}
                </span>
                <span className="num xsmall muted">{i.size ? bytesStr(i.size) : '—'}</span>
                {spd ? <span className="num xsmall muted">{spd}</span> : null}
                <span
                  className="xsmall transfer-status"
                  role="status"
                  data-error={i.status === 'error' ? 'true' : undefined}
                >
                  {labelText}
                </span>
                {i.status === 'uploading' || i.status === 'queued' || i.status === 'downloading' ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    aria-label={`Cancel ${i.kind} of ${i.name}`}
                    onClick={() => cancel(i.key)}
                  >
                    <IconClose width={16} height={16} />
                  </button>
                ) : null}
                {i.conflict ? (
                  <button type="button" className="btn" onClick={() => replace(i.key)}>
                    Replace existing
                  </button>
                ) : i.status === 'error' && i.kind === 'upload' ? (
                  <button type="button" className="btn" onClick={() => retry(i.key)}>
                    Retry
                  </button>
                ) : null}
                <div
                  className="progress"
                  style={{ flexBasis: '100%' }}
                  role="progressbar"
                  aria-label={`${i.kind === 'upload' ? 'Upload' : 'Download'} ${i.name}`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(p)}
                >
                  <span style={{ transform: `scaleX(${p / 100})` }} />
                </div>
                {i.error ? <span className="error-text" style={{ flexBasis: '100%' }}>{i.error}</span> : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
