import { createHash, timingSafeEqual } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { api, bodyCapped, HttpError, json, tooMany } from '@/server/api';
import { getDb } from '@/server/db';
import { getSetting } from '@/server/db/settings';
import { INGEST_MAX_BYTES, ingestSchema } from '@/lib/schemas';
import { upsertTelemetry } from '@/server/hosts/ingest';
import { hosts } from '@/server/db/schema';
import { logEvent } from '@/server/events';
import { clientKey, limiter } from '@/server/auth/limit';

/** Wrong tokens: 10 per 5 minutes per client, then a lockout doubling up to an hour. */
const authFailures = () => limiter('ingest-auth', { limit: 10, windowMs: 5 * 60_000, maxBackoffMs: 60 * 60_000 });
/** Accepted pushes: an agent sends one every 15 s; 240 a minute leaves room for many agents behind one NAT. */
const pushes = () => limiter('ingest', { limit: 240, windowMs: 60_000, maxBackoffMs: 5 * 60_000 });

const digest = (s: string) => createHash('sha256').update(s).digest();

/** Agent telemetry push. Auth: `Authorization: Bearer <ingest token>`. */
export const POST = api(async (req) => {
  const key = clientKey(req.headers);
  const wait = Math.max(authFailures().retryAfter(key), pushes().retryAfter(key));
  if (wait) throw tooMany(wait, 'requests');
  const db = getDb();
  const token = getSetting(db, 'ingestToken');
  const got = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  // Fixed-length digests: the comparison time says nothing about the token, not even its length.
  if (!token || !timingSafeEqual(digest(got), digest(token))) {
    authFailures().hit(key);
    throw new HttpError(401, 'Invalid ingest token');
  }
  pushes().hit(key);
  const p = await bodyCapped(req, ingestSchema, INGEST_MAX_BYTES);
  const existing = db.select({ source: hosts.source }).from(hosts).where(eq(hosts.id, p.hostId)).get();
  if (existing && existing.source !== 'agent') throw new HttpError(409, 'Host id belongs to a non-agent host');
  upsertTelemetry(db, p, 'agent');
  if (!existing) logEvent(db, 'info', 'agent', `New agent ${p.name} (${p.ip || 'no ip'})`);
  return json({ ok: true });
}, { public: true });
