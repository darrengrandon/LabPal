import { z } from 'zod';
import { api, body, HttpError, json } from '@/server/api';
import { getDb } from '@/server/db';
import { getSetting } from '@/server/db/settings';
import { verifyPassword } from '@/server/auth/password';
import { loginAllowed, startSession } from '@/server/auth/login';
import { logEvent } from '@/server/events';

export const POST = api(async (req) => {
  const { password } = await body(req, z.object({ password: z.string().min(1).max(200) }));
  if (!loginAllowed(req)) throw new HttpError(429, 'Too many attempts. Wait 5 minutes.');
  const db = getDb();
  const hash = getSetting(db, 'passwordHash');
  if (!hash || !verifyPassword(password, hash)) {
    logEvent(db, 'warn', 'auth', 'Failed sign-in attempt');
    throw new HttpError(401, 'Wrong password');
  }
  await startSession(req);
  logEvent(db, 'info', 'auth', 'Signed in');
  return json({ ok: true });
}, { public: true });
