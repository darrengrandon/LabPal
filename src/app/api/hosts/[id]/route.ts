import { eq } from 'drizzle-orm';
import { api, body, HttpError, json, type IdCtx } from '@/server/api';
import { getDb } from '@/server/db';
import { hosts } from '@/server/db/schema';
import { resolvePlacement } from '@/server/hosts/placement';
import { switchProfileById } from '@/lib/hardware/catalog/network';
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
  const { id, db, h } = await load(ctx);
  const p = await body(req, hostUpdate);
  if (typeof p.switchModel === 'string' && !switchProfileById(p.switchModel)) throw new HttpError(400, 'Unknown switch model');
  const placement = p.archetype !== undefined || p.rackId !== undefined || p.rackU !== undefined ? resolvePlacement(db, h, p) : {};
  db.update(hosts).set({ ...p, ...placement }).where(eq(hosts.id, id)).run();
  return json({ ok: true, ...placement });
});

export const DELETE = api(async (_req, ctx: IdCtx) => {
  const { id, db, h } = await load(ctx);
  if (h.source === 'local') throw new HttpError(400, 'The local host cannot be removed');
  db.delete(hosts).where(eq(hosts.id, id)).run();
  logEvent(db, 'info', 'agent', `Host removed: ${h.name}`);
  return json({ ok: true });
});
