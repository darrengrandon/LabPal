import { z } from 'zod';
import { api, body, json, type IdCtx } from '@/server/api';
import { getDocker } from '@/server/docker';
import { assertActionsEnabled } from '@/server/docker/guard';
import { getDb } from '@/server/db';
import { logEvent } from '@/server/events';

export const POST = api(async (req, ctx: IdCtx) => {
  assertActionsEnabled();
  const id = z.string().regex(/^[A-Za-z0-9_.-]{1,128}$/).parse((await ctx.params).id);
  const { action } = await body(req, z.object({ action: z.enum(['start', 'stop', 'restart']) }));
  const db = getDb();
  try {
    await getDocker().action(id, action);
  } catch (e) {
    logEvent(db, 'error', 'docker', `${action} ${id} failed: ${(e as Error).message}`);
    return json({ error: (e as Error).message }, 502);
  }
  logEvent(db, 'info', 'docker', `Container ${id}: ${action}`);
  return json({ ok: true });
});
