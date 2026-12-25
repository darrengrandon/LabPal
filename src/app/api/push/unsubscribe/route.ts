import { z } from 'zod';
import { api, body, json } from '@/server/api';
import { getDb } from '@/server/db';
import { removeSubscription } from '@/server/push/webpush';

const unsubscribeSchema = z.object({
  endpoint: z.string().trim().url().max(2048),
});

export const POST = api(async (req) => {
  const input = await body(req, unsubscribeSchema);
  const res = removeSubscription(getDb(), input.endpoint);
  return json({ ok: true, removed: res.removed, count: res.count });
});
