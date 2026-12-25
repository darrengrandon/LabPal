import { z } from 'zod';
import { api, body, HttpError, json } from '@/server/api';
import { getDb } from '@/server/db';
import { env } from '@/server/env';
import { ensureVapidKeys, saveSubscription, subscriptionCount } from '@/server/push/webpush';

const subscribeSchema = z.object({
  endpoint: z
    .string()
    .trim()
    .url('Invalid push endpoint URL')
    .max(2048)
    .refine((u) => /^https?:\/\//i.test(u), 'Endpoint must be http or https'),
  keys: z.object({
    p256dh: z.string().trim().min(20).max(200),
    auth: z.string().trim().min(10).max(100),
  }),
});

export const GET = api(async () => {
  const db = getDb();
  const keys = ensureVapidKeys(db);
  return json({ publicKey: keys.publicKey, count: subscriptionCount(db), demo: env().demo });
});

export const POST = api(async (req) => {
  const input = await body(req, subscribeSchema);
  try {
    const pub = Buffer.from(input.keys.p256dh, 'base64url');
    const auth = Buffer.from(input.keys.auth, 'base64url');
    if (pub.length !== 65 || pub[0] !== 0x04) throw new HttpError(400, 'Invalid p256dh key');
    if (auth.length !== 16) throw new HttpError(400, 'Invalid auth secret');
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, 'Invalid push subscription keys');
  }
  const db = getDb();
  ensureVapidKeys(db);
  const saved = saveSubscription(db, {
    endpoint: input.endpoint,
    p256dh: input.keys.p256dh,
    auth: input.keys.auth,
    userAgent: req.headers.get('user-agent') ?? '',
  });
  return json({ ok: true, id: saved.id, count: saved.count }, 201);
});
