import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { api, body, HttpError, json, tooMany } from '@/server/api';
import { clientKey, limiter } from '@/server/auth/limit';
import { getDb } from '@/server/db';
import { ensureSecret, getSetting, setSetting } from '@/server/db/settings';
import { hashPassword } from '@/server/auth/password';
import { startSession } from '@/server/auth/login';
import { archetypeSchema, passwordSchema } from '@/lib/schemas';
import { collectPayload } from '@/server/hosts/collector';
import { upsertTelemetry } from '@/server/hosts/ingest';
import { hosts } from '@/server/db/schema';
import { getDocker } from '@/server/docker';
import { env } from '@/server/env';
import { logEvent } from '@/server/events';

/** Setup runs hardware discovery and hashes a password: 20 calls per 5 minutes per client. */
function assertNotDone(req: Request) {
  if (env().demo || getSetting(getDb(), 'setupComplete')) throw new HttpError(409, 'Setup is already complete');
  const key = clientKey(req.headers);
  const calls = limiter('setup', { limit: 20, windowMs: 5 * 60_000, maxBackoffMs: 30 * 60_000 });
  const wait = calls.retryAfter(key);
  if (wait) throw tooMany(wait, 'requests');
  calls.hit(key);
}

/** Auto-discovery for the wizard: this host, Docker, storage root. */
export const GET = api(async (req) => {
  assertNotDone(req);
  const [payload, docker] = await Promise.all([collectPayload(), getDocker().available()]);
  return json({
    host: { id: payload.hostId, name: payload.name, archetype: payload.archetype, model: payload.model, os: payload.os, arch: payload.arch, ip: payload.ip, cpu: payload.telemetry.cpu, memTotal: payload.telemetry.memTotal, temp: payload.telemetry.temp },
    docker,
    storageRoot: env().storageRoot,
  });
}, { public: true });

export const POST = api(async (req) => {
  assertNotDone(req);
  const input = await body(
    req,
    z.object({ password: passwordSchema, hostName: z.string().trim().min(1).max(80), archetype: archetypeSchema, statusTitle: z.string().trim().min(1).max(80).default('Service status') }),
  );
  const db = getDb();
  const payload = await collectPayload();
  upsertTelemetry(db, payload, 'local');
  db.update(hosts).set({ name: input.hostName, archetype: input.archetype }).where(eq(hosts.id, payload.hostId)).run();
  setSetting(db, 'passwordHash', hashPassword(input.password));
  setSetting(db, 'statusTitle', input.statusTitle);
  ensureSecret(db, 'sessionSecret');
  ensureSecret(db, 'ingestToken');
  setSetting(db, 'setupComplete', true);
  await startSession(req);
  logEvent(db, 'info', 'system', `Setup complete for ${input.hostName}`);
  return json({ ok: true });
}, { public: true });
