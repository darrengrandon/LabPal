import { and, desc, eq, type SQL } from 'drizzle-orm';
import { api, json } from '@/server/api';
import { getDb } from '@/server/db';
import { events } from '@/server/db/schema';
import { z } from 'zod';

const q = z.object({
  source: z.enum(['monitor', 'alert', 'docker', 'auth', 'system', 'files', 'agent']).optional(),
  level: z.enum(['info', 'warn', 'error']).optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(300),
});

export const GET = api(async (req) => {
  const p = q.parse(Object.fromEntries(new URL(req.url).searchParams));
  const where: SQL[] = [];
  if (p.source) where.push(eq(events.source, p.source));
  if (p.level) where.push(eq(events.level, p.level));
  const rows = getDb().select().from(events).where(where.length ? and(...where) : undefined).orderBy(desc(events.ts), desc(events.id)).limit(p.limit).all();
  return json({ events: rows });
});
