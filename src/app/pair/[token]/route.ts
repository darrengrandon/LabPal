import { getDb } from '@/server/db';
import { clientKey, limiter } from '@/server/auth/limit';
import { findValidPairToken } from '@/server/discovery/pair';
import { buildPairScriptResponse } from '@/server/discovery/scripts';

const scriptLimiter = () => limiter('pair-script', { limit: 30, windowMs: 5 * 60_000, maxBackoffMs: 30 * 60_000 });

export async function GET(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const key = clientKey(req.headers);
  const wait = scriptLimiter().retryAfter(key);
  if (wait) {
    return new Response('# Too many requests.\n', {
      status: 429,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'retry-after': String(Math.max(1, Math.ceil(wait / 1000))) },
    });
  }
  scriptLimiter().hit(key);

  const raw = (await ctx.params).token;
  const row = findValidPairToken(getDb(), raw);
  if (!row) {
    return new Response('# Pairing link expired or already used.\n', {
      status: 404,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
    });
  }

  return buildPairScriptResponse(req, raw);
}
