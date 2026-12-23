import { eq } from 'drizzle-orm';
import { api, intParam, json, type IdCtx } from '@/server/api';
import { getDb } from '@/server/db';
import { maintenance } from '@/server/db/schema';

export const DELETE = api(async (_req, ctx: IdCtx) => {
  const id = intParam((await ctx.params).id);
  getDb().delete(maintenance).where(eq(maintenance.id, id)).run();
  return json({ ok: true });
});
