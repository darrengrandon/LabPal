import { eq } from 'drizzle-orm';
import { api, body, HttpError, json, type IdCtx } from '@/server/api';
import { getDb } from '@/server/db';
import { hosts, racks } from '@/server/db/schema';
import { hostUpdate } from '@/lib/schemas';
import { logEvent } from '@/server/events';

async function load(ctx: IdCtx) {
  const id = (await ctx.params).id;
  const db = getDb();
  const h = db.select().from(hosts).where(eq(hosts.id, id)).get();
  if (!h) throw new HttpError(404, 'Host not found');
  return { id, db, h };
}

export const PATCH = api(async (req, ctx: IdCtx) => {
  const { id, db } = await load(ctx);
  const p = await body(req, hostUpdate);
  if (p.rackId && !db.select().from(racks).where(eq(racks.id, p.rackId)).get()) throw new HttpError(400, 'Rack not found');
  db.update(hosts).set(p).where(eq(hosts.id, id)).run();
  return json({ ok: true });
});

export const DELETE = api(async (_req, ctx: IdCtx) => {
  const { id, db, h } = await load(ctx);
  if (h.source === 'local') throw new HttpError(400, 'The local host cannot be removed');
  db.delete(hosts).where(eq(hosts.id, id)).run();
  logEvent(db, 'info', 'agent', `Host removed: ${h.name}`);
  return json({ ok: true });
});
