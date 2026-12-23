import { eq } from 'drizzle-orm';
import { api, HttpError, intParam, json, type IdCtx } from '@/server/api';
import { getDb } from '@/server/db';
import { monitors } from '@/server/db/schema';
import { runMonitor } from '@/server/monitor/runner';

/** Run a check now and return its result. */
export const POST = api(async (_req, ctx: IdCtx) => {
  const id = intParam((await ctx.params).id);
  const db = getDb();
  const m = db.select().from(monitors).where(eq(monitors.id, id)).get();
  if (!m) throw new HttpError(404, 'Monitor not found');
  if (!m.enabled) throw new HttpError(409, 'Monitor is paused');
  const r = await runMonitor(db, m);
  return json({ result: r?.result ?? null, status: r?.next.status ?? m.status });
});
