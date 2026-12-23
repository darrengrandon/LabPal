import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { api, body, HttpError, intParam, json, type IdCtx } from '@/server/api';
import { getDb } from '@/server/db';
import { monitors } from '@/server/db/schema';
import { monitorDetail } from '@/server/queries';
import { monitorInput } from '@/lib/schemas';
import { saveMonitor } from '@/server/monitor/crud';
import { getScheduler } from '@/server/runtime';
import { logEvent } from '@/server/events';

async function load(ctx: IdCtx) {
  const id = intParam((await ctx.params).id);
  const db = getDb();
  const m = db.select().from(monitors).where(eq(monitors.id, id)).get();
  if (!m) throw new HttpError(404, 'Monitor not found');
  return { id, db, m };
}

export const GET = api(async (_req, ctx: IdCtx) => {
  const { id, db } = await load(ctx);
  return json(monitorDetail(db, id));
});

export const PUT = api(async (req, ctx: IdCtx) => {
  const { id, db } = await load(ctx);
  const input = await body(req, monitorInput);
  saveMonitor(db, input, id);
  getScheduler()?.runSoon(id);
  return json({ id });
});

/** Pause / resume. */
export const PATCH = api(async (req, ctx: IdCtx) => {
  const { id, db, m } = await load(ctx);
  const { enabled } = await body(req, z.object({ enabled: z.boolean() }));
  db.update(monitors).set({ enabled, ...(enabled ? { status: 'pending', failCount: 0 } : {}) }).where(eq(monitors.id, id)).run();
  if (enabled) getScheduler()?.runSoon(id);
  logEvent(db, 'info', 'monitor', `Monitor ${enabled ? 'resumed' : 'paused'}: ${m.name}`);
  return json({ ok: true });
});

export const DELETE = api(async (_req, ctx: IdCtx) => {
  const { id, db, m } = await load(ctx);
  db.delete(monitors).where(eq(monitors.id, id)).run();
  logEvent(db, 'info', 'monitor', `Monitor deleted: ${m.name}`);
  return json({ ok: true });
});
