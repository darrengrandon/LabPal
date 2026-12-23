import { api, json } from '@/server/api';
import { listDir } from '@/server/files/ops';
import { storageRoot } from '@/server/files/root';
import { cleanRel } from '@/server/files/jail';

export const GET = api(async (req) => {
  const p = new URL(req.url).searchParams.get('path') ?? '';
  return json({ path: cleanRel(p), entries: await listDir(storageRoot(), p) });
});
