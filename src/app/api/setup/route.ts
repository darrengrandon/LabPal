import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { api, body, HttpError, json } from '@/server/api';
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

function assertNotDone() {
  if (env().demo || getSetting(getDb(), 'setupComplete')) throw new HttpError(409, 'Setup is already complete');
}

/** Auto-discovery for the wizard: this host, Docker, storage root. */
export const GET = api(async () => {
  assertNotDone();
  const [payload, docker] = await Promise.all([collectPayload(), getDocker().available()]);
  return json({
    host: { id: payload.hostId, name: payload.name, archetype: payload.archetype, model: payload.model, os: payload.os, arch: payload.arch, ip: payload.ip, cpu: payload.telemetry.cpu, memTotal: payload.telemetry.memTotal, temp: payload.telemetry.temp },
    docker,
    storageRoot: env().storageRoot,
  });
}, { public: true });

export const POST = api(async (req) => {
  assertNotDone();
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
