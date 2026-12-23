import { z } from 'zod';
import { api, body, HttpError, json, tooMany } from '@/server/api';
import { getDb } from '@/server/db';
import { getSetting } from '@/server/db/settings';
import { verifyPassword } from '@/server/auth/password';
import { signInFailures, startSession } from '@/server/auth/login';
import { clientKey } from '@/server/auth/limit';
import { logEvent } from '@/server/events';

export const POST = api(async (req) => {
  const key = clientKey(req.headers);
  const failures = signInFailures();
  const wait = failures.retryAfter(key);
  if (wait) throw tooMany(wait);
  const { password } = await body(req, z.object({ password: z.string().min(1).max(200) }));
  const db = getDb();
  const hash = getSetting(db, 'passwordHash');
  if (!hash || !verifyPassword(password, hash)) {
    failures.hit(key);
    logEvent(db, 'warn', 'auth', 'Failed sign-in attempt');
    throw new HttpError(401, 'Wrong password');
  }
  failures.clear(key);
  await startSession(req);
  logEvent(db, 'info', 'auth', 'Signed in');
  return json({ ok: true });
}, { public: true });
