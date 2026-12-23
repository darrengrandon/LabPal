import { z } from 'zod';
import { api, body, HttpError, json, tooMany } from '@/server/api';
import { clientKey } from '@/server/auth/limit';
import { getDb } from '@/server/db';
import { getSetting, setSetting } from '@/server/db/settings';
import { hashPassword, verifyPassword } from '@/server/auth/password';
import { passwordSchema } from '@/lib/schemas';
import { env } from '@/server/env';
import { logEvent } from '@/server/events';
import { randomBytes } from 'node:crypto';
import { signInFailures, startSession } from '@/server/auth/login';

export const POST = api(async (req) => {
  if (env().demo) throw new HttpError(403, 'Password changes are disabled in demo mode');
  // Wrong current passwords count as failed sign-ins, so a borrowed session cannot brute-force it.
  const key = clientKey(req.headers);
  const failures = signInFailures();
  const wait = failures.retryAfter(key);
  if (wait) throw tooMany(wait);
  const { current, next } = await body(req, z.object({ current: z.string().min(1).max(200), next: passwordSchema }));
  const db = getDb();
  if (!verifyPassword(current, getSetting(db, 'passwordHash'))) {
    failures.hit(key);
    throw new HttpError(400, 'Current password is wrong', { current: 'Current password is wrong' });
  }
  setSetting(db, 'passwordHash', hashPassword(next));
  setSetting(db, 'sessionSecret', randomBytes(24).toString('base64url')); // sign out other sessions
  await startSession(req);
  logEvent(db, 'info', 'auth', 'Password changed');
  return json({ ok: true });
});
