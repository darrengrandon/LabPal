import { api, json } from '@/server/api';
import { getDocker } from '@/server/docker';
import { getDb } from '@/server/db';
import { getSetting } from '@/server/db/settings';

export const GET = api(async () => {
  const d = getDocker();
  const actions = getSetting(getDb(), 'dockerActions');
  if (!(await d.available())) return json({ available: false, kind: d.kind, actions, containers: [] });
  try {
    return json({ available: true, kind: d.kind, actions, containers: await d.list() });
  } catch (e) {
    return json({ available: false, kind: d.kind, actions, containers: [], error: (e as Error).message });
  }
});
