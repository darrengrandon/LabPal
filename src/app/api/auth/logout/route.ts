import { cookies } from 'next/headers';
import { api, json } from '@/server/api';
import { SESSION_COOKIE } from '@/server/auth/session';

export const POST = api(async () => {
  (await cookies()).delete(SESSION_COOKIE);
  return json({ ok: true });
}, { public: true });
