import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { api, body, HttpError, intParam, json, type IdCtx } from '@/server/api';
import { getDb } from '@/server/db';
import { channels } from '@/server/db/schema';
import { logEvent } from '@/server/events';

async function load(ctx: IdCtx) {
  const id = intParam((await ctx.params).id);
  const db = getDb();
  const c = db.select().from(channels).where(eq(channels.id, id)).get();
  if (!c) throw new HttpError(404, 'Channel not found');
  return { id, db, c };
}

export const PATCH = api(async (req, ctx: IdCtx) => {
  const { id, db } = await load(ctx);
  const p = await body(req, z.object({ enabled: z.boolean().optional(), name: z.string().trim().min(1).max(80).optional() }));
  db.update(channels).set(p).where(eq(channels.id, id)).run();
  return json({ ok: true });
});

export const DELETE = api(async (_req, ctx: IdCtx) => {
  const { id, db, c } = await load(ctx);
  db.delete(channels).where(eq(channels.id, id)).run();
  logEvent(db, 'info', 'alert', `Alert channel removed: ${c.name}`);
  return json({ ok: true });
});
