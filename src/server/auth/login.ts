import { cookies } from 'next/headers';
import { getDb } from '../db';
import { ensureSecret } from '../db/settings';
import { createSessionToken, SESSION_COOKIE, SESSION_TTL_MS } from './session';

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

/** Simple in-memory limiter: 8 attempts per 5 minutes per client. */
const g = globalThis as unknown as { __labpalLogin?: Map<string, { n: number; reset: number }> };
export function loginAllowed(req: Request, now = Date.now()): boolean {
  const map = (g.__labpalLogin ??= new Map());
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || 'local';
  const cur = map.get(ip);
  if (!cur || cur.reset < now) {
    map.set(ip, { n: 1, reset: now + 5 * 60_000 });
    return true;
  }
  cur.n++;
  return cur.n <= 8;
}
