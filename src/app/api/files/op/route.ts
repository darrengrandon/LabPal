import { z } from 'zod';
import { api, body, json } from '@/server/api';
import { mkdir, move, remove, rename } from '@/server/files/ops';
import { resolveDestination } from '@/server/files/destinations';
import { getDb } from '@/server/db';
import { logEvent } from '@/server/events';

const op = z.discriminatedUnion('op', [
  z.object({ op: z.literal('mkdir'), root: z.string().max(64).default('default'), path: z.string().max(4096), name: z.string().max(255) }),
  z.object({ op: z.literal('rename'), root: z.string().max(64).default('default'), path: z.string().max(4096), name: z.string().max(255) }),
  z.object({ op: z.literal('move'), root: z.string().max(64).default('default'), path: z.string().max(4096), dest: z.string().max(4096) }),
  z.object({ op: z.literal('delete'), root: z.string().max(64).default('default'), path: z.string().min(1).max(4096) }),
]);

export const POST = api(async (req) => {
  const p = await body(req, op);
  const { dest, absRoot } = resolveDestination(p.root, { requireWritable: true });
  let result: string | null = null;
  if (p.op === 'mkdir') result = await mkdir(absRoot, p.path, p.name);
  else if (p.op === 'rename') result = await rename(absRoot, p.path, p.name);
  else if (p.op === 'move') result = await move(absRoot, p.path, p.dest);
  else await remove(absRoot, p.path);
  const scope = dest.id === 'default' ? '' : `[${dest.label}] `;
  logEvent(getDb(), 'info', 'files', `${p.op} ${scope}${p.path}${result ? ` → ${result}` : ''}`);
  return json({ ok: true, path: result, root: dest.id });
});
