import { eq } from 'drizzle-orm';
import { api, body, HttpError, json, type IdCtx } from '@/server/api';
import { checkRackResize } from '@/server/hosts/placement';
import { getDb } from '@/server/db';
import { racks } from '@/server/db/schema';
import { rackInput } from '@/lib/schemas';

export const PATCH = api(async (req, ctx: IdCtx) => {
  const id = (await ctx.params).id;
  const p = await body(req, rackInput.partial());
  const db = getDb();
  if (!db.select({ id: racks.id }).from(racks).where(eq(racks.id, id)).get()) throw new HttpError(404, 'Rack not found');
  if (p.units !== undefined) checkRackResize(db, id, p.units);
  db.update(racks).set(p).where(eq(racks.id, id)).run();
  return json({ ok: true });
});

export const DELETE = api(async (_req, ctx: IdCtx) => {
  getDb().delete(racks).where(eq(racks.id, (await ctx.params).id)).run();
  return json({ ok: true });
});
