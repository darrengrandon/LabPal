import { api, json } from '@/server/api';
import { getDocker } from '@/server/docker';
import { assertActionsEnabled } from '@/server/docker/guard';
import { getDb } from '@/server/db';
import { logEvent } from '@/server/events';

export const POST = api(async () => {
  assertActionsEnabled();
  const r = await getDocker().prune();
  logEvent(getDb(), 'info', 'docker', `Pruned ${r.deleted} stopped containers, ${Math.round(r.reclaimed / 1048576)} MB reclaimed`);
  return json(r);
});
