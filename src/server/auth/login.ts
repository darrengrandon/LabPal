import 'server-only';
import { cookies } from 'next/headers';
import { getDb } from '../db';
import { ensureSecret, getSetting } from '../db/settings';
import { createSessionToken, renewedToken, SESSION_COOKIE, sessionCookieOptions } from './session';
import { limiter, type LimitRule } from './limit';

export async function startSession(req: Request) {
  const secret = ensureSecret(getDb(), 'sessionSecret');
  (await cookies()).set(SESSION_COOKIE, createSessionToken(secret), sessionCookieOptions(req));
}

/** Sliding renewal: an authed request on a token over a day old gets a fresh one. */
export async function renewSession(req: Request) {
  const jar = await cookies();
  const next = renewedToken(getSetting(getDb(), 'sessionSecret'), jar.get(SESSION_COOKIE)?.value);
  if (next) jar.set(SESSION_COOKIE, next, sessionCookieOptions(req));
}

/**
 * Failed sign-ins per client: 8 per 5 minutes, then a lockout that doubles up to an hour.
 * Successful sign-ins clear the count. Setup shares the rule under its own name.
 */
export const SIGN_IN_RULE: LimitRule = { limit: 8, windowMs: 5 * 60_000, maxBackoffMs: 60 * 60_000 };
export const signInFailures = () => limiter('sign-in', SIGN_IN_RULE);
