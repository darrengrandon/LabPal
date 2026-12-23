import { timingSafeEqual } from 'node:crypto';
import { api, body, HttpError, json } from '@/server/api';
import { getDb } from '@/server/db';
import { getSetting } from '@/server/db/settings';
import { ingestSchema } from '@/lib/schemas';
import { upsertTelemetry } from '@/server/hosts/ingest';
import { hosts } from '@/server/db/schema';
import { eq } from 'drizzle-orm';
import { logEvent } from '@/server/events';

/** Agent telemetry push. Auth: `Authorization: Bearer <ingest token>`. */
export const POST = api(async (req) => {
  const db = getDb();
  const token = getSetting(db, 'ingestToken');
  const got = Buffer.from((req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, ''));
  const want = Buffer.from(token);
  if (!token || got.length !== want.length || !timingSafeEqual(got, want)) throw new HttpError(401, 'Invalid ingest token');
  const p = await body(req, ingestSchema);
  const existing = db.select({ source: hosts.source }).from(hosts).where(eq(hosts.id, p.hostId)).get();
  if (existing && existing.source !== 'agent') throw new HttpError(409, 'Host id belongs to a non-agent host');
  upsertTelemetry(db, p, 'agent');
  if (!existing) logEvent(db, 'info', 'agent', `New agent ${p.name} (${p.ip || 'no ip'})`);
  return json({ ok: true });
}, { public: true });
