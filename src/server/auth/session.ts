import 'server-only';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = 'labpal_session';
/** A token lives 30 days; an active session gets a fresh one after a day of use. */
export const SESSION_TTL_MS = 30 * 86_400_000;
export const SESSION_RENEW_AFTER_MS = 86_400_000;
/** However active, a session ends 90 days after signing in. */
export const SESSION_MAX_AGE_MS = 90 * 86_400_000;

function sign(secret: string, data: string) {
  return createHmac('sha256', secret).update(data).digest('base64url');
}

/** Cookie attributes for the session token. */
export function sessionCookieOptions(req: Request) {
  const https = new URL(req.url).protocol === 'https:' || req.headers.get('x-forwarded-proto') === 'https';
  return { httpOnly: true, sameSite: 'lax' as const, secure: https, path: '/', maxAge: SESSION_TTL_MS / 1000 };
}

/** Token = "<expiresAt>.<signedInAt>.<nonce>.<hmac>". Expiry never passes the absolute cap. */
export function createSessionToken(secret: string, now = Date.now(), ttl = SESSION_TTL_MS, authAt = now): string {
  const exp = Math.min(now + ttl, authAt + SESSION_MAX_AGE_MS);
  const data = `${exp}.${authAt}.${randomBytes(12).toString('base64url')}`;
  return `${data}.${sign(secret, data)}`;
}

/** The token's expiry and sign-in time when it is genuine and current, else null. */
export function readSessionToken(secret: string, token: string | undefined, now = Date.now()): { exp: number; authAt: number } | null {
  if (!secret || !token || token.length > 512) return null;
  const i = token.lastIndexOf('.');
  if (i < 0) return null;
  const data = token.slice(0, i);
  // Fixed-length digests: the comparison never depends on what the client sent.
  const mac = createHmac('sha256', 'cmp').update(token.slice(i + 1)).digest();
  const want = createHmac('sha256', 'cmp').update(sign(secret, data)).digest();
  if (!timingSafeEqual(mac, want)) return null;
  const parts = data.split('.');
  // Tokens issued before the sign-in time was recorded: "<exp>.<nonce>".
  const [exp, authAt] = parts.length === 3 ? [Number(parts[0]), Number(parts[1])] : parts.length === 2 ? [Number(parts[0]), Number(parts[0]) - SESSION_TTL_MS] : [NaN, NaN];
  if (!Number.isSafeInteger(exp) || !Number.isSafeInteger(authAt)) return null;
  if (exp <= now || now - authAt > SESSION_MAX_AGE_MS) return null;
  return { exp, authAt };
}

export function verifySessionToken(secret: string, token: string | undefined, now = Date.now()): boolean {
  return readSessionToken(secret, token, now) !== null;
}

/** A fresh token (same sign-in time) once the current one is a day old; null when not due. */
export function renewedToken(secret: string, token: string | undefined, now = Date.now()): string | null {
  const s = readSessionToken(secret, token, now);
  if (!s) return null;
  const issuedAt = s.exp - SESSION_TTL_MS;
  if (now - issuedAt < SESSION_RENEW_AFTER_MS) return null;
  const next = createSessionToken(secret, now, SESSION_TTL_MS, s.authAt);
  const r = readSessionToken(secret, next, now);
  // At the cap the expiry cannot move: no new cookie on every request.
  return r && r.exp > s.exp ? next : null;
}
