import 'server-only';
import { desc } from 'drizzle-orm';
import type { DB } from './db';
import { events, type EventRow } from './db/schema';

export type EventLevel = EventRow['level'];
export type EventSource = EventRow['source'];

export function logEvent(db: DB, level: EventLevel, source: EventSource, message: string, ts = Date.now()) {
  db.insert(events).values({ ts, level, source, message: message.slice(0, 1000) }).run();
}

export function recentEvents(db: DB, limit = 200) {
  return db.select().from(events).orderBy(desc(events.ts), desc(events.id)).limit(limit).all();
}
