import 'server-only';
import { and, desc, eq, sql, type SQL } from 'drizzle-orm';
import type { DB } from '../db';
import { notifications } from '../db/schema';
import { olderThan } from '../queries';
import { toPage, type Cursor } from '@/lib/cursor';

export type NotificationRow = typeof notifications.$inferSelect;
export type Outcome = NotificationRow['outcome'];
export type NotificationKind = NotificationRow['kind'];

/**
 * Error text as stored and shown: URLs reduced to their origin (webhook paths and query strings
 * carry tokens), whitespace collapsed, at most 300 characters.
 */
export function cleanError(e: string | null | undefined): string | null {
  if (!e) return null;
  const s = e
    .replace(/\bhttps?:\/\/[^\s"'<>]+/gi, (u) => {
      try {
        return `${new URL(u).origin}/…`;
      } catch {
        return '[url]';
      }
    })
    .replace(/\s+/g, ' ')
    .trim();
  return s.length > 300 ? `${s.slice(0, 299)}…` : s;
}

export type NotificationEntry = {
  ts: number;
  kind: NotificationKind;
  monitorId: number | null;
  monitorName: string;
  channel: { id: number | null; name: string; type: string };
  outcome: Outcome;
  httpStatus?: number | null;
  error?: string | null;
  durationMs?: number | null;
};

export function recordNotification(db: DB, e: NotificationEntry): NotificationRow {
  return db
    .insert(notifications)
    .values({
      ts: e.ts,
      kind: e.kind,
      monitorId: e.monitorId,
      monitorName: e.monitorName.slice(0, 120),
      channelId: e.channel.id,
      channelName: e.channel.name.slice(0, 120),
      channelType: e.channel.type,
      outcome: e.outcome,
      httpStatus: e.httpStatus ?? null,
      error: cleanError(e.error),
      durationMs: e.durationMs ?? null,
    })
    .returning()
    .get();
}

/** Newest first, filtered by monitor, channel or outcome; keyset pages like the event log. */
export function listNotifications(db: DB, opts: { monitorId?: number; channelId?: number; outcome?: Outcome; limit?: number; before?: Cursor | null } = {}) {
  const limit = opts.limit ?? 50;
  const where: SQL[] = [];
  if (opts.monitorId !== undefined) where.push(eq(notifications.monitorId, opts.monitorId));
  if (opts.channelId !== undefined) where.push(eq(notifications.channelId, opts.channelId));
  if (opts.outcome) where.push(eq(notifications.outcome, opts.outcome));
  if (opts.before) where.push(olderThan(notifications.ts, notifications.id, opts.before));
  const rows = db.select().from(notifications).where(where.length ? and(...where) : undefined).orderBy(desc(notifications.ts), desc(notifications.id)).limit(limit + 1).all();
  return toPage(rows, limit, (r) => ({ ts: r.ts, id: r.id }));
}

/** Retention: rows older than `before`, in batches. */
export function pruneNotifications(db: DB, before: number): number {
  let total = 0;
  for (;;) {
    const n = db.delete(notifications).where(sql`${notifications.id} IN (SELECT ${notifications.id} FROM ${notifications} WHERE ${notifications.ts} < ${before} LIMIT 5000)`).run().changes;
    total += n;
    if (n < 5000) return total;
  }
}

/** The latest delivery per channel (for the channel list). */
export function lastPerChannel(db: DB): Map<number, NotificationRow> {
  const rows = db.all<{ id: number }>(sql`SELECT max(${notifications.id}) AS id FROM ${notifications} WHERE ${notifications.channelId} IS NOT NULL GROUP BY ${notifications.channelId}`);
  const out = new Map<number, NotificationRow>();
  if (!rows.length) return out;
  for (const r of db.select().from(notifications).where(sql`${notifications.id} IN (${sql.join(rows.map((x) => sql`${x.id}`), sql`, `)})`).all()) if (r.channelId !== null) out.set(r.channelId, r);
  return out;
}

