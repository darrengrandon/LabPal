import { z } from 'zod';
import { api, body, json } from '@/server/api';
import { getDb } from '@/server/db';
import { logEvent } from '@/server/events';
import { move, remove } from '@/server/files/ops';
import { resolveDestination } from '@/server/files/destinations';

const bulkSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('move'), root: z.string().max(64).default('default'), paths: z.array(z.string().min(1).max(4096)).min(1).max(500), dest: z.string().max(4096) }),
  z.object({ op: z.literal('delete'), root: z.string().max(64).default('default'), paths: z.array(z.string().min(1).max(4096)).min(1).max(500) }),
]);

export const POST = api(async (req) => {
  const p = await body(req, bulkSchema);
  const { dest, absRoot } = resolveDestination(p.root, { requireWritable: true });
  let done = 0;
  const errors: { path: string; error: string }[] = [];

  for (const itemPath of p.paths) {
    try {
      if (p.op === 'move') await move(absRoot, itemPath, p.dest);
      else await remove(absRoot, itemPath);
      done++;
    } catch (e) {
      errors.push({ path: itemPath, error: (e as Error).message });
    }
  }
  const scope = dest.id === 'default' ? '' : `[${dest.label}] `;
  logEvent(getDb(), errors.length ? 'warn' : 'info', 'files', `bulk ${p.op} ${scope}: ${done} ok, ${errors.length} failed`);
  return json({ ok: errors.length === 0, done, errors });
});
