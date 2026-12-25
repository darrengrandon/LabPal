import { z } from 'zod';
import { api, body, HttpError, intParam, json, type IdCtx } from '@/server/api';
import { getDb } from '@/server/db';
import { updateInboxItem } from '@/server/notify/inbox';

const patchSchema = z.object({
  read: z.boolean().optional(),
  pinned: z.boolean().optional(),
  dismissed: z.boolean().optional(),
});

export const PATCH = api(async (req, ctx: IdCtx) => {
  const id = intParam((await ctx.params).id);
  const patch = await body(req, patchSchema);
  const updated = updateInboxItem(getDb(), id, patch);
  if (!updated) throw new HttpError(404, 'Notification not found');
  return json({ item: updated });
});
