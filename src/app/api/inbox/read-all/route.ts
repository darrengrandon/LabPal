import { api, json } from '@/server/api';
import { getDb } from '@/server/db';
import { markAllInboxRead } from '@/server/notify/inbox';

export const POST = api(async () => {
  const updated = markAllInboxRead(getDb());
  return json({ ok: true, updated });
});
