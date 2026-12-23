import { z } from 'zod';
import { api, json, readJsonOptional, type IdCtx } from '@/server/api';
import { uploads } from '@/server/runtime';
import { getDb } from '@/server/db';
import { logEvent } from '@/server/events';

export const POST = api(async (req, ctx: IdCtx) => {
  const { overwrite } = z.object({ overwrite: z.boolean().default(false) }).parse((await readJsonOptional(req)) ?? {});
  const r = await uploads().complete((await ctx.params).id, overwrite);
  logEvent(getDb(), 'info', 'files', `Uploaded ${r.path}`);
  return json(r);
});
