import 'server-only';
import { desc, eq } from 'drizzle-orm';
import type { DB } from '../db';
import { events, incidents, monitors } from '../db/schema';
import { listMonitors } from '../queries';

export type Cell = string | number | boolean | null | undefined;
export type Column<T> = { key: string; get: (row: T) => Cell };

/**
 * RFC 4180 CSV. Text cells that a spreadsheet would run as a formula (leading = + - @, tab or
 * CR) get a leading apostrophe; numbers are written as numbers, so negative values stay intact.
 */
export function toCsv<T>(columns: Column<T>[], rows: T[]): string {
  const cell = (v: Cell): string => {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [columns.map((c) => cell(c.key)).join(',')];
  for (const r of rows) lines.push(columns.map((c) => cell(c.get(r))).join(','));
  return `${lines.join('\r\n')}\r\n`;
}

export function toJsonRows<T>(columns: Column<T>[], rows: T[]): Record<string, Cell>[] {
  return rows.map((r) => Object.fromEntries(columns.map((c) => [c.key, c.get(r) ?? null])));
}

const iso = (ts: number | null | undefined) => (ts ? new Date(ts).toISOString() : null);

export const EXPORT_KINDS = ['monitors', 'incidents', 'events'] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

/** Upper bound per export; events are pruned by the retention setting, so this is a safety cap, not a page size. */
export const EXPORT_MAX_ROWS = 100_000;

export function exportTable(db: DB, kind: ExportKind, now = Date.now()): { columns: Column<Record<string, Cell>>[]; rows: Record<string, Cell>[] } {
  const asCols = (keys: string[]) => keys.map((key) => ({ key, get: (r: Record<string, Cell>) => r[key] }));
  if (kind === 'monitors') {
    const cols: Column<ReturnType<typeof listMonitors>[number]>[] = [
      { key: 'id', get: (m) => m.id },
      { key: 'name', get: (m) => m.name },
      { key: 'type', get: (m) => m.type },
      { key: 'target', get: (m) => m.target },
      { key: 'status', get: (m) => (m.enabled ? m.status : 'paused') },
      { key: 'interval_sec', get: (m) => m.intervalSec },
      { key: 'retries', get: (m) => m.retries },
      { key: 'public', get: (m) => m.isPublic },
      { key: 'last_check', get: (m) => iso(m.lastCheckAt) },
      { key: 'last_latency_ms', get: (m) => m.lastLatencyMs },
      { key: 'uptime_24h_pct', get: (m) => m.uptime.d1 },
      { key: 'uptime_7d_pct', get: (m) => m.uptime.d7 },
      { key: 'uptime_30d_pct', get: (m) => m.uptime.d30 },
      { key: 'ssl_expires', get: (m) => iso(m.sslExpiresAt) },
    ];
    const rows = toJsonRows(cols, listMonitors(db, now));
    return { columns: asCols(cols.map((c) => c.key)), rows };
  }
  if (kind === 'incidents') {
    const rows = db
      .select({ id: incidents.id, monitorId: incidents.monitorId, monitor: monitors.name, startedAt: incidents.startedAt, resolvedAt: incidents.resolvedAt, cause: incidents.cause, note: incidents.note })
      .from(incidents)
      .innerJoin(monitors, eq(monitors.id, incidents.monitorId))
      .orderBy(desc(incidents.startedAt), desc(incidents.id))
      .limit(EXPORT_MAX_ROWS)
      .all()
      .map((i) => ({
        id: i.id,
        monitor_id: i.monitorId,
        monitor: i.monitor,
        started: iso(i.startedAt),
        resolved: iso(i.resolvedAt),
        duration_sec: i.resolvedAt ? Math.round((i.resolvedAt - i.startedAt) / 1000) : null,
        cause: i.cause,
        note: i.note,
      }));
    return { columns: asCols(['id', 'monitor_id', 'monitor', 'started', 'resolved', 'duration_sec', 'cause', 'note']), rows };
  }
  const rows = db
    .select()
    .from(events)
    .orderBy(desc(events.ts), desc(events.id))
    .limit(EXPORT_MAX_ROWS)
    .all()
    .map((e) => ({ id: e.id, time: iso(e.ts), level: e.level, source: e.source, message: e.message }));
  return { columns: asCols(['id', 'time', 'level', 'source', 'message']), rows };
}

/** "labpal-incidents-20261223-1840.csv" (UTC). */
export function exportFileName(kind: string, ext: string, now = Date.now()) {
  const s = new Date(now).toISOString();
  return `labpal-${kind}-${s.slice(0, 10).replace(/-/g, '')}-${s.slice(11, 16).replace(':', '')}.${ext}`;
}
