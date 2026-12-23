import { cookies } from 'next/headers';
import { getDb } from '../db';
import { getSetting } from '../db/settings';
import { env } from '../env';
import { SESSION_COOKIE, verifySessionToken } from './session';

/** Session check for server components and route handlers. Demo mode is always signed in. */
export async function isAuthed(): Promise<boolean> {
  if (env().demo) return true;
  const db = getDb();
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return verifySessionToken(getSetting(db, 'sessionSecret'), token);
}

export function isSetupComplete(): boolean {
  if (env().demo) return true;
  return getSetting(getDb(), 'setupComplete');
}

/** Same-origin check for state-changing requests (defence in depth on top of SameSite=Lax). */
export function sameOrigin(req: Request): boolean {
  if (req.method === 'GET' || req.method === 'HEAD') return true;
  const origin = req.headers.get('origin');
  if (!origin) return true;
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function json(data: unknown, status = 200, headers?: HeadersInit) {
  return Response.json(data, { status, headers: { 'cache-control': 'no-store', ...headers } });
}

/** Returns an error Response when the request may not proceed, else null. */
export async function guardApi(req: Request): Promise<Response | null> {
  if (!sameOrigin(req)) return json({ error: 'Cross-origin request refused' }, 403);
  if (!(await isAuthed())) return json({ error: 'Sign in required' }, 401);
  return null;
}

export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return undefined;
  }
}
