import { and, asc, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import type { DB } from './db';
import { channels, heartbeats, hostMetrics, hosts, incidents, maintenance, monitorChannels, monitors, racks, type Monitor } from './db/schema';
import type { HostView, MonitorStatus, MonitorView, RackView, Telemetry, Archetype } from '@/lib/types';
import { describeTarget } from './monitor/checks';
import { DAY, dayStatus, uptimePercent, type StatusCounts } from './monitor/uptime';
import { heatLevel, hostStatus } from './hosts/status';
import { parseIds } from './monitor/maintenance';
import { redactConfig } from './notify/dispatch';
import type { ChannelType } from '@/lib/schemas';

/** In demo mode the file hub is shown as running on the mini PC. */
const DEMO_HUB_HOST = 'tiny-01';

export function countsSince(db: DB, since: number, ids?: number[]) {
  const rows = db
    .select({ id: heartbeats.monitorId, status: heartbeats.status, n: sql<number>`count(*)` })
    .from(heartbeats)
    .where(ids ? and(gte(heartbeats.ts, since), inArray(heartbeats.monitorId, ids)) : gte(heartbeats.ts, since))
    .groupBy(heartbeats.monitorId, heartbeats.status)
    .all();
  const map = new Map<number, StatusCounts>();
  for (const r of rows) {
    const c = map.get(r.id) ?? {};
    c[r.status] = r.n;
    map.set(r.id, c);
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

export function listMonitors(db: DB, now = Date.now()): MonitorView[] {
  const all = db.select().from(monitors).orderBy(asc(monitors.name)).all();
  const d1 = countsSince(db, now - DAY);
  const d7 = countsSince(db, now - 7 * DAY);
  const d30 = countsSince(db, now - 30 * DAY);
  return all.map((m) =>
    toView(m, { d1: d1.get(m.id) ?? {}, d7: d7.get(m.id) ?? {}, d30: d30.get(m.id) ?? {} }, recentBeats(db, m.id, 60)),
  );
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
  return { monitor: view, config: parseJson<Record<string, unknown>>(m.config, {}), timeoutMs: m.timeoutMs, latency, incidents: inc, channelIds, now };
}

export function listIncidents(db: DB, limit = 100) {
  return db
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
    .orderBy(desc(incidents.startedAt))
    .limit(limit)
    .all();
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
  const since = now - 30 * 60_000;
  const metrics = db
    .select({ hostId: hostMetrics.hostId, ts: hostMetrics.ts, cpu: hostMetrics.cpu, mem: hostMetrics.mem, temp: hostMetrics.temp })
    .from(hostMetrics)
    .where(gte(hostMetrics.ts, since))
    .orderBy(asc(hostMetrics.ts))
    .all();
  return rows.map((h) => {
    const t = parseJson<Telemetry | null>(h.telemetry, null);
    const linked = mons.filter((m) => m.hostId === h.id).map(({ id, name, status }) => ({ id, name, status: status as MonitorStatus }));
    const history = metrics.filter((x) => x.hostId === h.id).slice(-60).map(({ ts, cpu, mem, temp }) => ({ ts, cpu, mem, temp }));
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
      lastSeen: h.lastSeen,
      status: hostStatus(t, h.lastSeen, linked.map((m) => m.status), now),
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
  // Integer day index. DAY must be a literal: a bound JS number is REAL in SQLite, making the
  // division fractional so every heartbeat became its own group.
  const dayBucket = sql`(${heartbeats.ts} / ${sql.raw(String(DAY))})`;
  const rows = ids.length
    ? db
        .select({ id: heartbeats.monitorId, day: sql<number>`${dayBucket}`.mapWith(Number), status: heartbeats.status, n: sql<number>`count(*)`.mapWith(Number) })
        .from(heartbeats)
        .where(and(inArray(heartbeats.monitorId, ids), gte(heartbeats.ts, start)))
        .groupBy(heartbeats.monitorId, dayBucket, heartbeats.status)
        .all()
    : [];
  const d30 = countsSince(db, now - 30 * DAY, ids);
  const firstDay = Math.floor(start / DAY);
  const list = pub.map((m) => {
    const days = Array.from({ length: 30 }, (_, i) => {
      const day = firstDay + i;
      const c: StatusCounts = {};
      for (const r of rows) if (r.id === m.id && r.day === day) c[r.status] = (c[r.status] ?? 0) + r.n;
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
  return { hosts: listHosts(db, now), racks: listRacks(db), now };
}
