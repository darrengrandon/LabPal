import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { api, body, HttpError, json } from '@/server/api';
import { getDb } from '@/server/db';
import { incidents } from '@/server/db/schema';
import { logEvent } from '@/server/events';

const idSchema = z.coerce.number().int().positive().max(2 ** 31);

/** Set or clear the public note on an incident (shown on /status and in its feed). */
export const PATCH = api(async (req, ctx: { params: Promise<{ id: string }> }) => {
  const id = idSchema.parse((await ctx.params).id);
  const { note } = await body(req, z.object({ note: z.string().trim().max(1000) }));
  const db = getDb();
  const r = db.update(incidents).set({ note }).where(eq(incidents.id, id)).run();
  if (!r.changes) throw new HttpError(404, 'Incident not found');
  logEvent(db, 'info', 'monitor', note ? `Incident ${id}: note updated` : `Incident ${id}: note removed`);
  return json({ ok: true });
});
