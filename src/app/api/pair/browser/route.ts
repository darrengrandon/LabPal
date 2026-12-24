import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { api, bodyCapped, HttpError, json, tooMany } from '@/server/api';
import { clientKey, limiter } from '@/server/auth/limit';
import { getDb } from '@/server/db';
import { hosts } from '@/server/db/schema';
import { consumePairCode, findValidPairCode } from '@/server/discovery/pair';
import { logEvent } from '@/server/events';
import { hostIdFrom } from '@/server/hosts/archetype';
import { upsertTelemetry } from '@/server/hosts/ingest';
import { describeBrowserDevice } from '@/lib/browser-device';
import { normalizePairCode } from '@/lib/pair-code';
import { browserPairSchema, type IngestPayload } from '@/lib/schemas';

const authFailures = () => limiter('pair-browser-auth', { limit: 10, windowMs: 5 * 60_000, maxBackoffMs: 60 * 60_000 });
const requests = () => limiter('pair-browser', { limit: 30, windowMs: 5 * 60_000, maxBackoffMs: 30 * 60_000 });

const MAX_BYTES = 16 * 1024;

/** Zero-SSH browser/phone pairing endpoint gated by a single-use 6-character code. */
export const POST = api(async (req) => {
  const key = clientKey(req.headers);
  const wait = Math.max(authFailures().retryAfter(key), requests().retryAfter(key));
  if (wait) throw tooMany(wait, 'pairing attempts');

  const input = await bodyCapped(req, browserPairSchema, MAX_BYTES);
  const db = getDb();
  const code = normalizePairCode(input.code);
  const row = code ? findValidPairCode(db, code) : null;
  if (!code || !row) {
    authFailures().hit(key);
    throw new HttpError(404, 'Pairing code is invalid, expired, or already used');
  }
  requests().hit(key);

  const summary = describeBrowserDevice(
    {
      ...input,
      userAgent: input.userAgent || req.headers.get('user-agent') || '',
    },
    { fallbackLabel: row.label },
  );

  const name = (input.displayName.trim() || row.label || summary.defaultName).slice(0, 80);
  const base = hostIdFrom(name);
  let hostId = base;
  if (db.select({ id: hosts.id }).from(hosts).where(eq(hosts.id, hostId)).get()) {
    hostId = `${base.slice(0, 58)}-${code.slice(0, 4).toLowerCase()}`;
  }
  if (db.select({ id: hosts.id }).from(hosts).where(eq(hosts.id, hostId)).get()) {
    hostId = `${base.slice(0, 54)}-${randomBytes(4).toString('hex')}`;
  }

  const ip = key !== 'local' && !key.includes('/') ? key : row.targetIp || '';
  if (!consumePairCode(db, code, hostId)) {
    throw new HttpError(404, 'Pairing code is invalid, expired, or already used');
  }

  const payload: IngestPayload = {
    hostId,
    name,
    archetype: summary.archetype,
    model: summary.model,
    os: summary.os,
    arch: summary.arch,
    ip,
    telemetry: {
      snapshot: true,
      cpu: 0,
      memUsed: 0,
      memTotal: input.deviceMemoryGb ? Math.round(input.deviceMemoryGb * 1024 * 1024 * 1024) : 0,
      temp: null,
      rx: 0,
      tx: 0,
      linkUp: true,
      uptimeSec: 0,
      load: null,
      disks: [],
      ...(input.hardwareConcurrency
        ? {
            hw: {
              cpu: {
                model: summary.deviceLabel.slice(0, 120),
                cores: input.hardwareConcurrency,
                threads: input.hardwareConcurrency,
                sockets: null,
                ghz: null,
                maxGhz: null,
              },
            },
          }
        : {}),
    },
  };

  upsertTelemetry(db, payload, 'agent');
  logEvent(db, 'info', 'agent', `Paired browser device ${payload.name} (${payload.os || summary.deviceClassLabel})`);
  return json({
    ok: true,
    hostId,
    host: {
      id: hostId,
      name: payload.name,
      model: payload.model,
      os: payload.os,
      archetype: payload.archetype,
      ip: payload.ip,
    },
  });
}, { public: true });
