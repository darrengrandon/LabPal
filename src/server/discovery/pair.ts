import 'server-only';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { and, eq, gt, isNull, lt } from 'drizzle-orm';
import type { DB } from '../db';
import { hosts, pairTokens } from '../db/schema';

export const PAIR_TTL_MS = 10 * 60_000;
export const PAIR_TOKEN_RE = /^[A-Za-z0-9_-]{20,80}$/;

const digestHex = (s: string) => createHash('sha256').update(s).digest('hex');
const digestBuf = (s: string) => createHash('sha256').update(s).digest();

/** Creates a short-lived (10 min), single-use pairing token stored hashed in SQLite. */
export function createPairToken(db: DB, opts: { label?: string; targetIp?: string } = {}, now = Date.now()): { id: string; token: string; expiresAt: number } {
  // Prune old expired rows opportunistically so the table stays tiny.
  db.delete(pairTokens).where(lt(pairTokens.expiresAt, now - 3_600_000)).run();
  const id = randomBytes(9).toString('base64url');
  const raw = randomBytes(24).toString('base64url');
  const expiresAt = now + PAIR_TTL_MS;
  db.insert(pairTokens)
    .values({
      id,
      tokenHash: digestHex(raw),
      label: opts.label ?? '',
      targetIp: opts.targetIp ?? '',
      createdAt: now,
      expiresAt,
      usedAt: null,
      hostId: null,
    })
    .run();
  return { id, token: raw, expiresAt };
}

/** Returns the active pair-token row if `raw` is well-formed, unused, and unexpired. */
export function findValidPairToken(db: DB, raw: string, now = Date.now()) {
  if (!PAIR_TOKEN_RE.test(raw)) return null;
  const h = digestHex(raw);
  const row = db.select().from(pairTokens).where(eq(pairTokens.tokenHash, h)).get();
  if (!row) return null;
  if (!timingSafeEqual(digestBuf(row.tokenHash), digestBuf(h))) return null;
  if (row.usedAt !== null || row.expiresAt <= now) return null;
  return row;
}

/** Atomically consumes a valid single-use pairing token and records the paired host id. */
export function consumePairToken(db: DB, raw: string, hostId: string, now = Date.now()): boolean {
  const row = findValidPairToken(db, raw, now);
  if (!row) return false;
  const res = db
    .update(pairTokens)
    .set({ usedAt: now, hostId })
    .where(and(eq(pairTokens.id, row.id), isNull(pairTokens.usedAt), gt(pairTokens.expiresAt, now)))
    .run();
  return res.changes > 0;
}

/** Returns the live onboarding status for a pairing session id. */
export function getPairStatus(db: DB, id: string, now = Date.now()) {
  const row = db.select().from(pairTokens).where(eq(pairTokens.id, id)).get();
  if (!row) return null;
  if (row.usedAt !== null && row.hostId) {
    const h = db
      .select({ id: hosts.id, name: hosts.name, model: hosts.model, archetype: hosts.archetype, ip: hosts.ip })
      .from(hosts)
      .where(eq(hosts.id, row.hostId))
      .get();
    return { id: row.id, status: 'connected' as const, expiresAt: row.expiresAt, hostId: row.hostId, host: h ?? null };
  }
  if (row.expiresAt <= now) {
    return { id: row.id, status: 'expired' as const, expiresAt: row.expiresAt, hostId: null, host: null };
  }
  return { id: row.id, status: 'waiting' as const, expiresAt: row.expiresAt, hostId: null, host: null };
}
