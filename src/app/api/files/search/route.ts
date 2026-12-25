import { api, json } from '@/server/api';
import { search } from '@/server/files/ops';
import { resolveDestination } from '@/server/files/destinations';

export const GET = api(async (req) => {
  const sp = new URL(req.url).searchParams;
  const q = (sp.get('q') ?? '').slice(0, 100);
  const { absRoot } = resolveDestination(sp.get('root'));
  return json({ results: await search(absRoot, sp.get('path') ?? '', q) });
});
