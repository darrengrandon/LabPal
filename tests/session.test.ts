import { describe, expect, it } from 'vitest';
import { createSessionToken, readSessionToken, renewedToken, SESSION_MAX_AGE_MS, SESSION_RENEW_AFTER_MS, SESSION_TTL_MS, sessionCookieOptions, verifySessionToken } from '@/server/auth/session';
import { createHmac } from 'node:crypto';

const DAY = 86_400_000;
const req = (url: string, headers: Record<string, string> = {}) => new Request(url, { headers });

describe('session cookie', () => {
  it('is HttpOnly, SameSite=Lax, path-wide and expires with the token', () => {
    expect(sessionCookieOptions(req('http://lab.lan:3000/api/auth/login'))).toEqual({ httpOnly: true, sameSite: 'lax', secure: false, path: '/', maxAge: SESSION_TTL_MS / 1000 });
  });

  it('is Secure over HTTPS, directly or behind a TLS-terminating proxy', () => {
    expect(sessionCookieOptions(req('https://lab.example.org/api/auth/login')).secure).toBe(true);
    expect(sessionCookieOptions(req('http://127.0.0.1:3000/api/auth/login', { 'x-forwarded-proto': 'https' })).secure).toBe(true);
  });
});

describe('session token', () => {
  it('carries the sign-in time and verifies until it expires', () => {
    const t = createSessionToken('s', 1000, SESSION_TTL_MS, 1000);
    expect(readSessionToken('s', t, 2000)).toEqual({ exp: 1000 + SESSION_TTL_MS, authAt: 1000 });
    expect(verifySessionToken('s', t, 1000 + SESSION_TTL_MS + 1)).toBe(false);
    expect(verifySessionToken('other', t, 2000)).toBe(false);
  });

  it('tampering with any part fails: expiry, sign-in time, nonce or MAC', () => {
    const t = createSessionToken('s', 1000, SESSION_TTL_MS, 1000);
    const [exp, authAt, nonce, mac] = t.split('.') as [string, string, string, string];
    for (const bad of [`9${exp}.${authAt}.${nonce}.${mac}`, `${exp}.${Number(authAt) + 1}.${nonce}.${mac}`, `${exp}.${authAt}.x${nonce}.${mac}`, `${exp}.${authAt}.${nonce}.${mac.slice(1)}`]) {
      expect(verifySessionToken('s', bad, 2000), bad).toBe(false);
    }
  });

  it('never throws on garbage, whatever its length or characters', () => {
    for (const g of ['', '.', '...', 'a.b.c.d.e', '1.2.3.' + 'x'.repeat(5000), '1.2.3.名前', '\u0000.1.2.3', 'NaN.NaN.x.y', '-1.-1.x.y']) {
      expect(() => verifySessionToken('s', g, 0)).not.toThrow();
      expect(verifySessionToken('s', g, 0)).toBe(false);
    }
  });

  it('tokens from before the sign-in time was added keep working until they expire', () => {
    const data = `${1000 + SESSION_TTL_MS}.legacynonce`;
    const legacy = `${data}.${createHmac('sha256', 's').update(data).digest('base64url')}`;
    expect(readSessionToken('s', legacy, 2000)).toEqual({ exp: 1000 + SESSION_TTL_MS, authAt: 1000 });
  });
});

describe('session renewal', () => {
  const signIn = 10 * DAY;
  const first = createSessionToken('s', signIn, SESSION_TTL_MS, signIn);

  it('is not due within the first day of a token', () => {
    expect(renewedToken('s', first, signIn + SESSION_RENEW_AFTER_MS - 1)).toBeNull();
  });

  it('after a day of use issues a fresh token: new nonce, same sign-in time, expiry pushed out', () => {
    const now = signIn + 2 * DAY;
    const next = renewedToken('s', first, now)!;
    expect(next).not.toBeNull();
    expect(next).not.toBe(first);
    expect(readSessionToken('s', next, now)).toEqual({ exp: now + SESSION_TTL_MS, authAt: signIn });
  });

  it('never extends past the absolute cap from sign-in; then the session ends', () => {
    let token = first;
    let now = signIn;
    for (let i = 0; i < 200 && token; i++) {
      now += 5 * DAY;
      const r = readSessionToken('s', token, now);
      if (!r) break;
      expect(r.exp).toBeLessThanOrEqual(signIn + SESSION_MAX_AGE_MS);
      token = renewedToken('s', token, now) ?? token;
    }
    expect(verifySessionToken('s', token, signIn + SESSION_MAX_AGE_MS + 1)).toBe(false);
    // A forged far-future expiry is caught by the MAC; an honest token past the cap by authAt.
    const stale = createSessionToken('s', signIn + SESSION_MAX_AGE_MS - DAY, SESSION_TTL_MS, signIn);
    expect(verifySessionToken('s', stale, signIn + SESSION_MAX_AGE_MS + 1)).toBe(false);
  });

  it('near the cap, where the expiry cannot move, no new token is issued', () => {
    const capped = createSessionToken('s', signIn + SESSION_MAX_AGE_MS - 5 * DAY, SESSION_TTL_MS, signIn);
    expect(renewedToken('s', capped, signIn + SESSION_MAX_AGE_MS - 3 * DAY)).toBeNull();
  });

  it('an invalid token is never renewed', () => {
    expect(renewedToken('s', 'garbage', signIn + 2 * DAY)).toBeNull();
    expect(renewedToken('other', first, signIn + 2 * DAY)).toBeNull();
  });
});
