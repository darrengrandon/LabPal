import { createHash, timingSafeEqual } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { api, bodyCapped, HttpError, json, tooMany } from '@/server/api';
import { getDb } from '@/server/db';
import { getSetting } from '@/server/db/settings';
import { INGEST_MAX_BYTES, ingestSchema, type IngestPayload } from '@/lib/schemas';
import { upsertTelemetry } from '@/server/hosts/ingest';
import { detectArchetype, systemModel } from '@/server/hosts/archetype';
import { chassisTypeName } from '@/server/hosts/hostfs';
import { consumePairToken, findValidPairToken } from '@/server/discovery/pair';
import { hosts } from '@/server/db/schema';
import { logEvent } from '@/server/events';
import { clientKey, limiter } from '@/server/auth/limit';

/** Wrong tokens: 10 per 5 minutes per client, then a lockout doubling up to an hour. */
const authFailures = () => limiter('ingest-auth', { limit: 10, windowMs: 5 * 60_000, maxBackoffMs: 60 * 60_000 });
/** Accepted pushes: an agent sends one every 15 s; 240 a minute leaves room for many agents behind one NAT. */
const pushes = () => limiter('ingest', { limit: 240, windowMs: 60_000, maxBackoffMs: 5 * 60_000 });

const digest = (s: string) => createHash('sha256').update(s).digest();

/** Agent telemetry push. Auth: `Authorization: Bearer <ingest or single-use pairing token>`. */
export const POST = api(async (req) => {
  const key = clientKey(req.headers);
  const wait = Math.max(authFailures().retryAfter(key), pushes().retryAfter(key));
  if (wait) throw tooMany(wait, 'requests');
  const db = getDb();
  const permanent = getSetting(db, 'ingestToken');
  const got = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  // Fixed-length digests: the comparison time says nothing about the token, not even its length.
  const isPermanent = Boolean(permanent) && timingSafeEqual(digest(got), digest(permanent));
  const isPair = !isPermanent && Boolean(findValidPairToken(db, got));
  if (!isPermanent && !isPair) {
    authFailures().hit(key);
    throw new HttpError(401, 'Invalid ingest token');
  }
  pushes().hit(key);
  const raw = await bodyCapped(req, ingestSchema, INGEST_MAX_BYTES);
  const existing = db.select({ source: hosts.source }).from(hosts).where(eq(hosts.id, raw.hostId)).get();
  if (existing && existing.source !== 'agent') throw new HttpError(409, 'Host id belongs to a non-agent host');

  const resolvedModel = systemModel({ model: raw.model });
  const resolvedArchetype =
    raw.archetype === 'auto'
      ? detectArchetype({
          model: resolvedModel,
          chassisType: chassisTypeName(raw.chassisType),
          arch: raw.arch,
          hostname: raw.name,
        })
      : raw.archetype;

  const payload: IngestPayload = {
    ...raw,
    model: resolvedModel,
    archetype: resolvedArchetype,
    telemetry: isPair ? { ...raw.telemetry, snapshot: true } : raw.telemetry,
  };

  if (isPair && !consumePairToken(db, got, payload.hostId)) {
    throw new HttpError(401, 'Pairing token expired or already used');
  }

  upsertTelemetry(db, payload, 'agent');
  if (!existing) logEvent(db, 'info', 'agent', `${isPair ? 'Paired' : 'New'} agent ${payload.name} (${payload.ip || 'no ip'})`);
  return json({ ok: true, paired: isPair, hostId: payload.hostId, archetype: resolvedArchetype });
}, { public: true });
