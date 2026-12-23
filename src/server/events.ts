import 'server-only';
import type { DB } from './db';
import { events, type EventRow } from './db/schema';

export type EventLevel = EventRow['level'];
export type EventSource = EventRow['source'];

export function logEvent(db: DB, level: EventLevel, source: EventSource, message: string, ts = Date.now()) {
  db.insert(events).values({ ts, level, source, message: message.slice(0, 1000) }).run();
}
