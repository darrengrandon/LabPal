import 'server-only';
import { getSetting } from './db/settings';
import { monitorQuiet } from '@/lib/schemas';
import type { MonitorQuiet } from '@/lib/alerting';
import { and, asc, desc, eq, gte, inArray, lt, sql, type SQL } from 'drizzle-orm';
import { toPage, type Cursor } from '@/lib/cursor';
import type { DB } from './db';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';
import { channels, events, heartbeatHours, heartbeats, hostMetrics, hosts, incidents, maintenance, monitorChannels, monitors, racks, type Monitor } from './db/schema';

type EventRow = typeof events.$inferSelect;
import type { BayLayout, HostView, MonitorStatus, MonitorView, RackView, Telemetry, Archetype } from '@/lib/types';
import { describeTarget } from './monitor/checks';
import { DAY, dayStatus, uptimePercent, type StatusCounts } from './monitor/uptime';
import { heatLevel, hostStatus } from './hosts/status';
import { parseIds } from './monitor/maintenance';
import { redactConfig } from './notify/dispatch';
import type { ChannelType } from '@/lib/schemas';

/** In demo mode the file hub is shown as running on the mini PC. */
const DEMO_HUB_HOST = 'tiny-01';

const HOUR = 3_600_000;

function addCounts(map: Map<number, StatusCounts>, rows: { id: number; status: MonitorStatus; n: number }[]) {
  for (const r of rows) {
    const c = map.get(r.id) ?? {};
    c[r.status] = (c[r.status] ?? 0) + r.n;
    map.set(r.id, c);
  }
}

/**
 * Heartbeat counts per monitor and status since `since` (exact). Whole hours come from the
 * trigger-maintained `heartbeat_hours` rollup; only the partial first hour reads raw rows, so
 * the cost no longer grows with the window.
 */
export function countsSince(db: DB, since: number, ids?: number[]) {
  const monitorIds = ids ?? db.select({ id: monitors.id }).from(monitors).all().map((r) => r.id);
  const map = new Map<number, StatusCounts>();
  if (!monitorIds.length) return map;
  const firstHour = Math.ceil(since / HOUR);
  addCounts(
    map,
    db
      .select({ id: heartbeatHours.monitorId, status: heartbeatHours.status, n: sql<number>`sum(${heartbeatHours.n})`.mapWith(Number) })
      .from(heartbeatHours)
      .where(and(inArray(heartbeatHours.monitorId, monitorIds), gte(heartbeatHours.hour, firstHour)))
      .groupBy(heartbeatHours.monitorId, heartbeatHours.status)
      .all(),
  );
  if (since < firstHour * HOUR) {
    addCounts(
      map,
      db
        .select({ id: heartbeats.monitorId, status: heartbeats.status, n: sql<number>`count(*)`.mapWith(Number) })
        .from(heartbeats)
        .where(and(inArray(heartbeats.monitorId, monitorIds), gte(heartbeats.ts, since), lt(heartbeats.ts, firstHour * HOUR)))
        .groupBy(heartbeats.monitorId, heartbeats.status)
        .all(),
    );
  }
  return map;
}

function recentBeats(db: DB, id: number, limit: number) {
  return db
    .select({ ts: heartbeats.ts, status: heartbeats.status, latencyMs: heartbeats.latencyMs })
    .from(heartbeats)
    .where(eq(heartbeats.monitorId, id))
    .orderBy(desc(heartbeats.ts))
    .limit(limit)
    .all()
    .reverse();
}

export function parseJson<T>(s: string | null | undefined, fallback: T): T {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

function toView(m: Monitor, c: { d1: StatusCounts; d7: StatusCounts; d30: StatusCounts }, beats: MonitorView['beats']): MonitorView {
  return {
    id: m.id,
    name: m.name,
    type: m.type,
    target: describeTarget(m.type, parseJson(m.config, {})),
    intervalSec: m.intervalSec,
    retries: m.retries,
    enabled: m.enabled,
    isPublic: m.isPublic,
    status: m.status,
    failCount: m.failCount,
    lastCheckAt: m.lastCheckAt,
    lastLatencyMs: m.lastLatencyMs,
    lastMessage: m.lastMessage,
    sslExpiresAt: m.sslExpiresAt,
    hostId: m.hostId,
    uptime: { d1: uptimePercent(c.d1), d7: uptimePercent(c.d7), d30: uptimePercent(c.d30) },
    spark: beats.slice(-40).map((b) => b.latencyMs),
    beats,
  };
}

function addWindowCounts(map: Map<number, StatusCounts>, rows: { id: number; status: MonitorStatus; n: number }[]) {
  for (const r of rows) {
    if (r.n <= 0) continue;
    const c = map.get(r.id) ?? {};
    c[r.status] = (c[r.status] ?? 0) + r.n;
    map.set(r.id, c);
  }
}

/**
 * Computes exact heartbeat counts for d1, d7, and d30 in a single rollup SQL pass plus at most
 * one raw-row pass covering the three partial first hours.
 */
function countsWindows(db: DB, now: number, ids: number[]) {
  const s1 = now - DAY;
  const s7 = now - 7 * DAY;
  const s30 = now - 30 * DAY;
  const h1 = Math.ceil(s1 / HOUR);
  const h7 = Math.ceil(s7 / HOUR);
  const h30 = Math.ceil(s30 / HOUR);
  const d1 = new Map<number, StatusCounts>();
  const d7 = new Map<number, StatusCounts>();
  const d30 = new Map<number, StatusCounts>();
  if (!ids.length) return { d1, d7, d30 };

  const rollupRows = db
    .select({
      id: heartbeatHours.monitorId,
      status: heartbeatHours.status,
      n1: sql<number>`sum(case when ${heartbeatHours.hour} >= ${h1} then ${heartbeatHours.n} else 0 end)`.mapWith(Number),
      n7: sql<number>`sum(case when ${heartbeatHours.hour} >= ${h7} then ${heartbeatHours.n} else 0 end)`.mapWith(Number),
      n30: sql<number>`sum(${heartbeatHours.n})`.mapWith(Number),
    })
    .from(heartbeatHours)
    .where(and(inArray(heartbeatHours.monitorId, ids), gte(heartbeatHours.hour, h30)))
    .groupBy(heartbeatHours.monitorId, heartbeatHours.status)
    .all();

  for (const r of rollupRows) {
    if (r.n1 > 0) {
      const c = d1.get(r.id) ?? {};
      c[r.status] = (c[r.status] ?? 0) + r.n1;
      d1.set(r.id, c);
    }
    if (r.n7 > 0) {
      const c = d7.get(r.id) ?? {};
      c[r.status] = (c[r.status] ?? 0) + r.n7;
      d7.set(r.id, c);
    }
    if (r.n30 > 0) {
      const c = d30.get(r.id) ?? {};
      c[r.status] = (c[r.status] ?? 0) + r.n30;
      d30.set(r.id, c);
    }
  }

  const slices: [number, number, Map<number, StatusCounts>][] = [];
  if (s1 < h1 * HOUR) slices.push([s1, h1 * HOUR, d1]);
  if (s7 < h7 * HOUR) slices.push([s7, h7 * HOUR, d7]);
  if (s30 < h30 * HOUR) slices.push([s30, h30 * HOUR, d30]);

  for (const [lo, hi, target] of slices) {
    addWindowCounts(
      target,
      db
        .select({ id: heartbeats.monitorId, status: heartbeats.status, n: sql<number>`count(*)`.mapWith(Number) })
        .from(heartbeats)
        .where(and(inArray(heartbeats.monitorId, ids), gte(heartbeats.ts, lo), lt(heartbeats.ts, hi)))
        .groupBy(heartbeats.monitorId, heartbeats.status)
        .all(),
    );
  }
  return { d1, d7, d30 };
}

export function listMonitors(db: DB, now = Date.now(), opts?: { includeBeats?: boolean }): MonitorView[] {
  const includeBeats = opts?.includeBeats !== false;
  const all = db.select().from(monitors).orderBy(asc(monitors.name)).all();
  const ids = all.map((m) => m.id);
  const { d1, d7, d30 } = countsWindows(db, now, ids);
  return all.map((m) => {
    const beats = recentBeats(db, m.id, includeBeats ? 60 : 40);
    const view = toView(m, { d1: d1.get(m.id) ?? {}, d7: d7.get(m.id) ?? {}, d30: d30.get(m.id) ?? {} }, beats);
    if (!includeBeats) view.beats = [];
    return view;
  });
}

export function monitorDetail(db: DB, id: number, now = Date.now()) {
  const m = db.select().from(monitors).where(eq(monitors.id, id)).get();
  if (!m) return null;
  const c = (since: number) => countsSince(db, since, [id]).get(id) ?? {};
  const view = toView(m, { d1: c(now - DAY), d7: c(now - 7 * DAY), d30: c(now - 30 * DAY) }, recentBeats(db, id, 90));
  const series = db
    .select({ ts: heartbeats.ts, latencyMs: heartbeats.latencyMs, status: heartbeats.status })
    .from(heartbeats)
    .where(and(eq(heartbeats.monitorId, id), gte(heartbeats.ts, now - DAY)))
    .orderBy(asc(heartbeats.ts))
    .all();
  const step = Math.max(1, Math.ceil(series.length / 240));
  const latency = series.filter((_, i) => i % step === 0);
  const inc = db.select().from(incidents).where(eq(incidents.monitorId, id)).orderBy(desc(incidents.startedAt)).limit(50).all();
  const channelIds = db.select({ id: monitorChannels.channelId }).from(monitorChannels).where(eq(monitorChannels.monitorId, id)).all().map((r) => r.id);
  return { monitor: view, config: parseJson<Record<string, unknown>>(m.config, {}), timeoutMs: m.timeoutMs, quiet: monitorQuietOf(m), renotifyMin: m.renotifyMin, latency, incidents: inc, channelIds, now };
}

/** A monitor's stored quiet hours rule; anything unreadable means "inherit". */
export function monitorQuietOf(m: Pick<Monitor, 'quiet'>): MonitorQuiet {
  const r = monitorQuiet.safeParse(parseJson<unknown>(m.quiet ?? 'null', null));
  return r.success ? r.data : { mode: 'inherit' };
}

/** Keyset condition: rows after the cursor in (ts, id) descending order. */
export function olderThan(ts: SQLiteColumn, id: SQLiteColumn, c: Cursor): SQL {
  return sql`(${ts} < ${c.ts} or (${ts} = ${c.ts} and ${id} < ${c.id}))`;
}

/** Newest-first incidents, one page at a time (see `@/lib/cursor`). */
export function listIncidents(db: DB, opts: { limit?: number; before?: Cursor | null } = {}) {
  const limit = opts.limit ?? 100;
  const c = opts.before;
  const rows = db
    .select({
      id: incidents.id,
      monitorId: incidents.monitorId,
      monitorName: monitors.name,
      startedAt: incidents.startedAt,
      resolvedAt: incidents.resolvedAt,
      cause: incidents.cause,
      note: incidents.note,
    })
    .from(incidents)
    .innerJoin(monitors, eq(monitors.id, incidents.monitorId))
    .where(c ? olderThan(incidents.startedAt, incidents.id, c) : undefined)
    .orderBy(desc(incidents.startedAt), desc(incidents.id))
    .limit(limit + 1)
    .all();
  return toPage(rows, limit, (r) => ({ ts: r.startedAt, id: r.id }));
}

/** Newest-first events, optionally filtered, one page at a time. */
export function listEvents(db: DB, opts: { source?: EventRow['source']; level?: EventRow['level']; limit?: number; before?: Cursor | null } = {}) {
  const limit = opts.limit ?? 100;
  const c = opts.before;
  const where: SQL[] = [];
  if (opts.source) where.push(eq(events.source, opts.source));
  if (opts.level) where.push(eq(events.level, opts.level));
  if (c) where.push(olderThan(events.ts, events.id, c));
  const rows = db.select().from(events).where(where.length ? and(...where) : undefined).orderBy(desc(events.ts), desc(events.id)).limit(limit + 1).all();
  return toPage(rows, limit, (r) => ({ ts: r.ts, id: r.id }));
}

export function listMaintenance(db: DB) {
  return db
    .select()
    .from(maintenance)
    .orderBy(desc(maintenance.startsAt))
    .all()
    .map((w) => ({ ...w, monitorIds: parseIds(w.monitorIds) }));
}

export function listChannels(db: DB) {
  return db
    .select()
    .from(channels)
    .orderBy(asc(channels.name))
    .all()
    .map((c) => ({ ...c, config: redactConfig(c.type as ChannelType, parseJson(c.config, {})) }));
}

export function listRacks(db: DB): RackView[] {
  return db.select().from(racks).orderBy(asc(racks.name)).all();
}

export function listHosts(db: DB, now = Date.now()): HostView[] {
  const rows = db.select().from(hosts).orderBy(asc(hosts.name)).all();
  const mons = db.select({ id: monitors.id, name: monitors.name, status: monitors.status, hostId: monitors.hostId }).from(monitors).all();
  const monsByHost = new Map<string, { id: number; name: string; status: MonitorStatus }[]>();
  for (const m of mons) {
    if (!m.hostId) continue;
    const list = monsByHost.get(m.hostId);
    const item = { id: m.id, name: m.name, status: m.status as MonitorStatus };
    if (list) list.push(item);
    else monsByHost.set(m.hostId, [item]);
  }
  const since = now - 30 * 60_000;
  return rows.map((h) => {
    const t = parseJson<Telemetry | null>(h.telemetry, null);
    const linked = monsByHost.get(h.id) ?? [];
    const history = db
      .select({ ts: hostMetrics.ts, cpu: hostMetrics.cpu, mem: hostMetrics.mem, temp: hostMetrics.temp })
      .from(hostMetrics)
      .where(and(eq(hostMetrics.hostId, h.id), gte(hostMetrics.ts, since)))
      .orderBy(desc(hostMetrics.ts))
      .limit(60)
      .all()
      .reverse();
    const singleSample = h.source === 'agent' && Boolean(t) && h.lastSeen > 0 && h.lastSeen === h.createdAt;
    return {
      id: h.id,
      name: h.name,
      archetype: h.archetype as Archetype,
      model: h.model,
      source: h.source,
      os: h.os,
      arch: h.arch,
      ip: h.ip,
      rackId: h.rackId,
      rackU: h.rackU,
      bayLayout: (h.bayLayout as BayLayout | null) ?? null,
      switchModel: h.switchModel ?? null,
      lastSeen: h.lastSeen,
      status: hostStatus(t, h.lastSeen, linked.map((m) => m.status), now, { singleSample }),
      snapshot: Boolean(t?.snapshot),
      singleSample,
      heat: heatLevel(t),
      telemetry: t,
      witnessLatencyMs: h.witnessLatencyMs,
      hub: h.source === 'local' || h.id === DEMO_HUB_HOST,
      monitors: linked,
      history,
    };
  });
}

/** Public status page data: only monitors flagged public. */
export function statusPageData(db: DB, now = Date.now()) {
  const pub = db.select().from(monitors).where(and(eq(monitors.isPublic, true), eq(monitors.enabled, true))).orderBy(asc(monitors.name)).all();
  const ids = pub.map((m) => m.id);
  const start = Math.floor(now / DAY) * DAY - 29 * DAY;
  // Integer day index from the hourly rollup (UTC days are whole hours). The divisor must be a
  // literal: a bound JS number is REAL in SQLite, which would make the division fractional.
  const dayBucket = sql`(${heartbeatHours.hour} / ${sql.raw(String(DAY / HOUR))})`;
  const rows = ids.length
    ? db
        .select({ id: heartbeatHours.monitorId, day: sql<number>`${dayBucket}`.mapWith(Number), status: heartbeatHours.status, n: sql<number>`sum(${heartbeatHours.n})`.mapWith(Number) })
        .from(heartbeatHours)
        .where(and(inArray(heartbeatHours.monitorId, ids), gte(heartbeatHours.hour, start / HOUR)))
        .groupBy(heartbeatHours.monitorId, dayBucket, heartbeatHours.status)
        .all()
    : [];
  const byDay = new Map<string, StatusCounts>();
  for (const r of rows) {
    const key = `${r.id}:${r.day}`;
    const c = byDay.get(key) ?? {};
    c[r.status] = (c[r.status] ?? 0) + r.n;
    byDay.set(key, c);
  }
  const d30 = countsSince(db, now - 30 * DAY, ids);
  const firstDay = Math.floor(start / DAY);
  const list = pub.map((m) => {
    const days = Array.from({ length: 30 }, (_, i) => {
      const day = firstDay + i;
      const c = byDay.get(`${m.id}:${day}`) ?? {};
      return { day: day * DAY, status: dayStatus(c), uptime: uptimePercent(c) };
    });
    return { id: m.id, name: m.name, status: m.status, uptime30: uptimePercent(d30.get(m.id) ?? {}), latencyMs: m.lastLatencyMs, days };
  });
  const inc = ids.length
    ? db
        .select({ id: incidents.id, monitorName: monitors.name, startedAt: incidents.startedAt, resolvedAt: incidents.resolvedAt, note: incidents.note })
        .from(incidents)
        .innerJoin(monitors, eq(monitors.id, incidents.monitorId))
        .where(and(inArray(incidents.monitorId, ids), gte(incidents.startedAt, now - 14 * DAY)))
        .orderBy(desc(incidents.startedAt))
        .limit(20)
        .all()
    : [];
  return { monitors: list, incidents: inc };
}

/** Rack page payload (hosts + racks + server time). */
export function rackData(db: DB, now = Date.now()) {
  return { hosts: listHosts(db, now), racks: listRacks(db), power: getSetting(db, 'power'), now };
}
