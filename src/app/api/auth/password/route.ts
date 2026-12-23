import { z } from 'zod';
import { api, body, HttpError, json } from '@/server/api';
import { getDb } from '@/server/db';
import { getSetting, setSetting } from '@/server/db/settings';
import { hashPassword, verifyPassword } from '@/server/auth/password';
import { passwordSchema } from '@/lib/schemas';
import { env } from '@/server/env';
import { logEvent } from '@/server/events';
import { randomBytes } from 'node:crypto';
import { startSession } from '@/server/auth/login';

export const POST = api(async (req) => {
  if (env().demo) throw new HttpError(403, 'Password changes are disabled in demo mode');
  const { current, next } = await body(req, z.object({ current: z.string().min(1), next: passwordSchema }));
  const db = getDb();
  if (!verifyPassword(current, getSetting(db, 'passwordHash'))) throw new HttpError(400, 'Current password is wrong', { current: 'Current password is wrong' });
  setSetting(db, 'passwordHash', hashPassword(next));
  setSetting(db, 'sessionSecret', randomBytes(24).toString('base64url')); // sign out other sessions
  await startSession(req);
  logEvent(db, 'info', 'auth', 'Password changed');
  return json({ ok: true });
});
