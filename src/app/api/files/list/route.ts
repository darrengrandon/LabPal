import { api, json } from '@/server/api';
import { listDir } from '@/server/files/ops';
import { resolveDestination } from '@/server/files/destinations';
import { cleanRel } from '@/server/files/jail';

export const GET = api(async (req) => {
  const sp = new URL(req.url).searchParams;
  const p = sp.get('path') ?? '';
  const { dest, absRoot } = resolveDestination(sp.get('root'));
  return json({ root: dest.id, path: cleanRel(p), entries: await listDir(absRoot, p), writable: dest.writable });
});
