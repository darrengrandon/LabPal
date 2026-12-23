import { env } from '@/server/env';
import { json } from '@/server/api';

export async function GET() {
  const e = env();
  return json({ ok: true, mode: e.agent ? 'agent' : e.demo ? 'demo' : 'server' });
}
