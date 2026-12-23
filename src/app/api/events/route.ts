import { z } from 'zod';
import { api, HttpError, json } from '@/server/api';
import { getDb } from '@/server/db';
import { listEvents } from '@/server/queries';
import { parseCursor } from '@/lib/cursor';

const q = z.object({
  source: z.enum(['monitor', 'alert', 'docker', 'auth', 'system', 'files', 'agent']).optional(),
  level: z.enum(['info', 'warn', 'error']).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  before: z.string().max(40).optional(),
});

/** Newest-first event log. `next` is the cursor for older rows (`?before=`), null at the end. */
export const GET = api(async (req) => {
  const p = q.parse(Object.fromEntries(new URL(req.url).searchParams));
  const before = p.before === undefined ? null : parseCursor(p.before);
  if (p.before !== undefined && !before) throw new HttpError(400, 'Invalid cursor');
  const page = listEvents(getDb(), { source: p.source, level: p.level, limit: p.limit, before });
  return json({ events: page.items, next: page.next });
});
