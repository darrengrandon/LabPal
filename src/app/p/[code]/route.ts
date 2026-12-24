import { getDb } from '@/server/db';
import { clientKey, limiter } from '@/server/auth/limit';
import { normalizePairCode } from '@/lib/pair-code';
import { findValidPairCode } from '@/server/discovery/pair';
import { buildPairScriptResponse } from '@/server/discovery/scripts';

const codeFailures = () => limiter('pair-code-auth', { limit: 10, windowMs: 5 * 60_000, maxBackoffMs: 60 * 60_000 });
const scriptLimiter = () => limiter('pair-script', { limit: 30, windowMs: 5 * 60_000, maxBackoffMs: 30 * 60_000 });

export async function GET(req: Request, ctx: { params: Promise<{ code: string }> }) {
  const key = clientKey(req.headers);
  const wait = Math.max(codeFailures().retryAfter(key), scriptLimiter().retryAfter(key));
  if (wait) {
    return new Response('# Too many requests.\n', {
      status: 429,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'retry-after': String(Math.max(1, Math.ceil(wait / 1000))) },
    });
  }

  const raw = (await ctx.params).code;
  const code = normalizePairCode(raw);
  const row = code ? findValidPairCode(getDb(), code) : null;
  if (!row || !code) {
    codeFailures().hit(key);
    return new Response('# Pairing code expired, invalid, or already used.\n', {
      status: 404,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
    });
  }

  scriptLimiter().hit(key);
  return buildPairScriptResponse(req, code);
}
