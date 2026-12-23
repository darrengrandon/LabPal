import { z } from 'zod';
import { api, HttpError, json } from '@/server/api';
import { getDb } from '@/server/db';
import { listNotifications } from '@/server/notify/log';
import { parseCursor } from '@/lib/cursor';

const id = z.string().regex(/^[1-9][0-9]{0,15}$/).transform(Number).refine(Number.isSafeInteger);
const q = z.object({
  monitorId: id.optional(),
  channelId: id.optional(),
  outcome: z.enum(['sent', 'failed', 'simulated', 'suppressed']).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(50),
  before: z.string().max(40).optional(),
});

/** Notification audit log, newest first; `next` is the cursor for older rows (`?before=`). */
export const GET = api(async (req) => {
  const p = q.parse(Object.fromEntries(new URL(req.url).searchParams));
  const before = p.before === undefined ? null : parseCursor(p.before);
  if (p.before !== undefined && !before) throw new HttpError(400, 'Invalid cursor');
  const page = listNotifications(getDb(), { monitorId: p.monitorId, channelId: p.channelId, outcome: p.outcome, limit: p.limit, before });
  return json({ notifications: page.items, next: page.next });
});
