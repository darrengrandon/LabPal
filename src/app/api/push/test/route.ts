import { api, json } from '@/server/api';
import { getDb } from '@/server/db';
import { env } from '@/server/env';
import { createInboxItem } from '@/server/notify/inbox';
import { sendPushToAll } from '@/server/push/webpush';

export const POST = api(async () => {
  const db = getDb();
  const title = 'LabPal test ping';
  const body = 'Browser and phone pings are configured for this LabPal instance.';
  createInboxItem(db, {
    severity: 'info',
    title,
    message: body,
    sourceType: 'push',
    sourceId: 'test',
  });
  const summary = await sendPushToAll(db, { title, body, tag: 'labpal-test-ping', url: '/settings#pings', severity: 'info' }, { demo: env().demo });
  return json({ ok: true, ...summary });
});
