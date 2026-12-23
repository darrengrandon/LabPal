import 'server-only';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = 'labpal_session';
export const SESSION_TTL_MS = 30 * 86_400_000;

function sign(secret: string, data: string) {
  return createHmac('sha256', secret).update(data).digest('base64url');
}

/** Token = "<expiresAt>.<nonce>.<hmac>" */
export function createSessionToken(secret: string, now = Date.now(), ttl = SESSION_TTL_MS): string {
  const data = `${now + ttl}.${randomBytes(12).toString('base64url')}`;
  return `${data}.${sign(secret, data)}`;
}

export function verifySessionToken(secret: string, token: string | undefined, now = Date.now()): boolean {
  if (!secret || !token) return false;
  const i = token.lastIndexOf('.');
  if (i < 0) return false;
  const data = token.slice(0, i);
  const mac = Buffer.from(token.slice(i + 1));
  const want = Buffer.from(sign(secret, data));
  if (mac.length !== want.length || !timingSafeEqual(mac, want)) return false;
  const exp = Number(data.split('.')[0]);
  return Number.isFinite(exp) && exp > now;
}
