import 'server-only';
import { and, isNotNull, lt, sql } from 'drizzle-orm';
import type { DB } from './db';
import { events, heartbeats, incidents, monitors } from './db/schema';
import { getSetting } from './db/settings';
import { logEvent } from './events';
import { pruneNotifications } from './notify/log';
import { shared } from './global';
import { DAY } from './monitor/uptime';

import { isRetentionDays, type RetentionDays } from '@/lib/retention';

export { RETENTION_DAYS, isRetentionDays, type RetentionDays } from '@/lib/retention';

/** Rows per DELETE: short write transactions, so checks and the UI never wait long on the lock. */
const BATCH = 5000;

export type PruneResult = { heartbeats: number; events: number; incidents: number; notifications: number; extra: number; before: number };

/** Hooks other modules can add to the prune (the notification log is built in). */
export type Pruner = (db: DB, before: number) => number;
const extra = shared('retentionPruners', () => new Map<string, Pruner>());
export const registerPruner = (name: string, p: Pruner) => void extra.set(name, p);

/** Repeat a batched DELETE until a batch comes back short; returns how many rows went. */
function batched(db: DB, run: () => number): number {
  let total = 0;
  for (;;) {
    const n = run();
    total += n;
    if (n < BATCH) return total;
  }
}

/**
 * Remove history older than `days`: heartbeats (the hourly rollups follow through their
 * triggers), events, resolved incidents, the notification log, and whatever registered a pruner. Ongoing incidents are
 * always kept. Check results get one more day so the longest uptime window shown (the retention
 * period itself) is complete. Heartbeats are deleted per monitor so each batch walks the
 * (monitor, ts) index.
 */
export function pruneHistory(db: DB, now: number, days: RetentionDays): PruneResult {
  const before = now - days * DAY;
  const beatsBefore = before - DAY;
  let beats = 0;
  for (const { id } of db.select({ id: monitors.id }).from(monitors).all())
    beats += batched(db, () => db.delete(heartbeats).where(sql`${heartbeats.id} IN (SELECT ${heartbeats.id} FROM ${heartbeats} WHERE ${heartbeats.monitorId} = ${id} AND ${heartbeats.ts} < ${beatsBefore} LIMIT ${BATCH})`).run().changes);
  // Heartbeats of monitors that no longer exist (normally removed by the cascade).
  beats += db.delete(heartbeats).where(sql`${heartbeats.monitorId} NOT IN (SELECT ${monitors.id} FROM ${monitors})`).run().changes;
  const ev = batched(db, () => db.delete(events).where(sql`${events.id} IN (SELECT ${events.id} FROM ${events} WHERE ${events.ts} < ${before} LIMIT ${BATCH})`).run().changes);
  const inc = db.delete(incidents).where(and(isNotNull(incidents.resolvedAt), lt(incidents.resolvedAt, before))).run().changes;
  const sent = pruneNotifications(db, before);
  let more = 0;
  for (const p of extra.values()) more += p(db, before);
  return { heartbeats: beats, events: ev, incidents: inc, notifications: sent, extra: more, before };
}

const state = shared('retention', (): { last: (PruneResult & { at: number; days: RetentionDays }) | null; running: boolean } => ({ last: null, running: false }));

/** The last prune (for the Self-Check panel). */
export const lastPrune = () => state.last;

/** Run the prune with the current setting; logs what it removed. Never runs twice at once. */
export function runRetention(db: DB, now = Date.now()): PruneResult | null {
  if (state.running) return null;
  state.running = true;
  try {
    const days = getSetting(db, 'retentionDays');
    const r = pruneHistory(db, now, isRetentionDays(days) ? days : 30);
    state.last = { ...r, at: now, days: isRetentionDays(days) ? days : 30 };
    const n = r.heartbeats + r.events + r.incidents + r.notifications + r.extra;
    if (n > 0) logEvent(db, 'info', 'system', `Retention: removed ${r.heartbeats} check results, ${r.events} events, ${r.incidents} resolved incidents, ${r.notifications} notification records${r.extra ? ` and ${r.extra} other records` : ''} older than ${state.last.days} days`);
    return r;
  } finally {
    state.running = false;
  }
}

/** Only for tests: forget the last run. */
export const resetRetentionState = () => {
  state.last = null;
  state.running = false;
};
