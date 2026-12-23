import { eq } from 'drizzle-orm';
import { api, body, json, type IdCtx } from '@/server/api';
import { getDb } from '@/server/db';
import { racks } from '@/server/db/schema';
import { rackInput } from '@/lib/schemas';

export const PATCH = api(async (req, ctx: IdCtx) => {
  const id = (await ctx.params).id;
  const p = await body(req, rackInput.partial());
  getDb().update(racks).set(p).where(eq(racks.id, id)).run();
  return json({ ok: true });
});

export const DELETE = api(async (_req, ctx: IdCtx) => {
  getDb().delete(racks).where(eq(racks.id, (await ctx.params).id)).run();
  return json({ ok: true });
});
