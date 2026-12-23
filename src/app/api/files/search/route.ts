import { api, json } from '@/server/api';
import { search } from '@/server/files/ops';
import { storageRoot } from '@/server/files/root';

export const GET = api(async (req) => {
  const sp = new URL(req.url).searchParams;
  const q = (sp.get('q') ?? '').slice(0, 100);
  return json({ results: await search(storageRoot(), sp.get('path') ?? '', q) });
});
