import 'server-only';
import { cookies } from 'next/headers';
import { getDb } from '../db';
import { ensureSecret } from '../db/settings';
import { createSessionToken, SESSION_COOKIE, SESSION_TTL_MS } from './session';
import { limiter, type LimitRule } from './limit';

export async function startSession(req: Request) {
  const secret = ensureSecret(getDb(), 'sessionSecret');
  const https = new URL(req.url).protocol === 'https:' || req.headers.get('x-forwarded-proto') === 'https';
  (await cookies()).set(SESSION_COOKIE, createSessionToken(secret), {
    httpOnly: true,
    sameSite: 'lax',
    secure: https,
    path: '/',
    maxAge: SESSION_TTL_MS / 1000,
  });
}

/**
 * Failed sign-ins per client: 8 per 5 minutes, then a lockout that doubles up to an hour.
 * Successful sign-ins clear the count. Setup shares the rule under its own name.
 */
export const SIGN_IN_RULE: LimitRule = { limit: 8, windowMs: 5 * 60_000, maxBackoffMs: 60 * 60_000 };
export const signInFailures = () => limiter('sign-in', SIGN_IN_RULE);
