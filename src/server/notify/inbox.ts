import 'server-only';
import { and, count, desc, eq, lt, sql, type SQL } from 'drizzle-orm';
import type { DB } from '../db';
import { inboxNotifications, type InboxNotificationRow } from '../db/schema';

export type InboxSeverity = InboxNotificationRow['severity'];
export type InboxSourceType = InboxNotificationRow['sourceType'];
export type InboxFilter = 'all' | 'unread' | 'pinned';

export type InboxItemInput = {
  severity?: InboxSeverity;
  title: string;
  message?: string;
  sourceType?: InboxSourceType;
  sourceId?: string;
  pinned?: boolean;
  read?: boolean;
};

export function createInboxItem(db: DB, input: InboxItemInput, now = Date.now()): InboxNotificationRow {
  return db
    .insert(inboxNotifications)
    .values({
      severity: input.severity ?? 'info',
      title: input.title.trim().slice(0, 140),
      message: (input.message ?? '').trim().slice(0, 500),
      sourceType: input.sourceType ?? 'system',
      sourceId: (input.sourceId ?? '').slice(0, 120),
      read: Boolean(input.read),
      pinned: Boolean(input.pinned),
      dismissed: false,
      createdAt: now,
    })
    .returning()
    .get();
}

export function inboxSummary(db: DB) {
  const unreadCount =
    db
      .select({ n: count() })
      .from(inboxNotifications)
      .where(and(eq(inboxNotifications.dismissed, false), eq(inboxNotifications.read, false)))
      .get()?.n ?? 0;

  const pinned = db
    .select()
    .from(inboxNotifications)
    .where(and(eq(inboxNotifications.dismissed, false), eq(inboxNotifications.pinned, true)))
    .orderBy(desc(inboxNotifications.createdAt), desc(inboxNotifications.id))
    .limit(10)
    .all();

  return { unreadCount, pinned };
}

export function listInbox(db: DB, filter: InboxFilter = 'all', limit = 60) {
  const where: SQL[] = [eq(inboxNotifications.dismissed, false)];
  if (filter === 'unread') where.push(eq(inboxNotifications.read, false));
  if (filter === 'pinned') where.push(eq(inboxNotifications.pinned, true));

  const items = db
    .select()
    .from(inboxNotifications)
    .where(and(...where))
    .orderBy(desc(inboxNotifications.pinned), desc(inboxNotifications.createdAt), desc(inboxNotifications.id))
    .limit(Math.max(1, Math.min(200, limit)))
    .all();

  return { items, ...inboxSummary(db) };
}

export function updateInboxItem(
  db: DB,
  id: number,
  patch: { read?: boolean; pinned?: boolean; dismissed?: boolean },
): InboxNotificationRow | null {
  const next: Partial<typeof inboxNotifications.$inferInsert> = {};
  if (patch.read !== undefined) next.read = patch.read;
  if (patch.pinned !== undefined) {
    next.pinned = patch.pinned;
    if (patch.pinned) next.dismissed = false;
  }
  if (patch.dismissed !== undefined) {
    next.dismissed = patch.dismissed;
    if (patch.dismissed) {
      next.pinned = false;
      next.read = true;
    }
  }
  if (Object.keys(next).length === 0) {
    return db.select().from(inboxNotifications).where(eq(inboxNotifications.id, id)).get() ?? null;
  }
  return db.update(inboxNotifications).set(next).where(eq(inboxNotifications.id, id)).returning().get() ?? null;
}

export function markAllInboxRead(db: DB): number {
  return db
    .update(inboxNotifications)
    .set({ read: true })
    .where(and(eq(inboxNotifications.dismissed, false), eq(inboxNotifications.read, false)))
    .run().changes;
}

/** Retention: deletes old unpinned rows that were dismissed or already read. */
export function pruneInbox(db: DB, before: number): number {
  return db
    .delete(inboxNotifications)
    .where(
      and(
        eq(inboxNotifications.pinned, false),
        lt(inboxNotifications.createdAt, before),
        sql`(${inboxNotifications.dismissed} = 1 OR ${inboxNotifications.read} = 1)`,
      ),
    )
    .run().changes;
}
