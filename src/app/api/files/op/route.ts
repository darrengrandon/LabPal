import { z } from 'zod';
import { api, body, json } from '@/server/api';
import { mkdir, move, remove, rename } from '@/server/files/ops';
import { storageRoot } from '@/server/files/root';
import { getDb } from '@/server/db';
import { logEvent } from '@/server/events';

const op = z.discriminatedUnion('op', [
  z.object({ op: z.literal('mkdir'), path: z.string().max(4096), name: z.string().max(255) }),
  z.object({ op: z.literal('rename'), path: z.string().max(4096), name: z.string().max(255) }),
  z.object({ op: z.literal('move'), path: z.string().max(4096), dest: z.string().max(4096) }),
  z.object({ op: z.literal('delete'), path: z.string().min(1).max(4096) }),
]);

export const POST = api(async (req) => {
  const p = await body(req, op);
  const root = storageRoot();
  let result: string | null = null;
  if (p.op === 'mkdir') result = await mkdir(root, p.path, p.name);
  else if (p.op === 'rename') result = await rename(root, p.path, p.name);
  else if (p.op === 'move') result = await move(root, p.path, p.dest);
  else await remove(root, p.path);
  logEvent(getDb(), 'info', 'files', `${p.op} ${p.path}${result ? ` → ${result}` : ''}`);
  return json({ ok: true, path: result });
});
