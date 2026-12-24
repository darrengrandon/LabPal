import 'server-only';
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { and, eq, gt, isNull, lt } from 'drizzle-orm';
import type { DB } from '../db';
import { hosts, pairTokens } from '../db/schema';
import { normalizePairCode, PAIR_CODE_ALPHABET, PAIR_CODE_LENGTH } from '@/lib/pair-code';

export const PAIR_TTL_MS = 10 * 60_000;
export const PAIR_TOKEN_RE = /^[A-Za-z0-9_-]{20,80}$/;

const digestHex = (s: string) => createHash('sha256').update(s).digest('hex');
const digestBuf = (s: string) => createHash('sha256').update(s).digest();

function generatePairCode(): string {
  let out = '';
  for (let i = 0; i < PAIR_CODE_LENGTH; i++) {
    out += PAIR_CODE_ALPHABET[randomInt(0, PAIR_CODE_ALPHABET.length)]!;
  }
  return out;
}

/** Deletes expired pairing tokens past the grace window so the table stays bounded. */
export function prunePairTokens(db: DB, now = Date.now(), graceMs = 3_600_000): number {
  return db.delete(pairTokens).where(lt(pairTokens.expiresAt, now - graceMs)).run().changes;
}

/** Creates a short-lived (10 min), single-use pairing token and 6-char code stored hashed in SQLite. */
export function createPairToken(db: DB, opts: { label?: string; targetIp?: string } = {}, now = Date.now()): { id: string; token: string; code: string; expiresAt: number } {
  // Prune old expired rows opportunistically so the table stays tiny.
  prunePairTokens(db, now);
  const id = randomBytes(9).toString('base64url');
  const raw = randomBytes(24).toString('base64url');
  let code = generatePairCode();
  for (let attempt = 0; attempt < 8; attempt++) {
    const ch = digestHex(code);
    const active = db
      .select({ id: pairTokens.id })
      .from(pairTokens)
      .where(and(eq(pairTokens.codeHash, ch), isNull(pairTokens.usedAt), gt(pairTokens.expiresAt, now)))
      .get();
    if (!active) break;
    code = generatePairCode();
  }
  const expiresAt = now + PAIR_TTL_MS;
  db.insert(pairTokens)
    .values({
      id,
      tokenHash: digestHex(raw),
      codeHash: digestHex(code),
      label: opts.label ?? '',
      targetIp: opts.targetIp ?? '',
      createdAt: now,
      expiresAt,
      usedAt: null,
      hostId: null,
    })
    .run();
  return { id, token: raw, code, expiresAt };
}

/** Returns the active pair-token row if `rawCode` is a valid, unused, unexpired 6-char code. */
export function findValidPairCode(db: DB, rawCode: string, now = Date.now()) {
  const norm = normalizePairCode(rawCode);
  if (!norm) return null;
  const h = digestHex(norm);
  const row = db
    .select()
    .from(pairTokens)
    .where(and(eq(pairTokens.codeHash, h), isNull(pairTokens.usedAt), gt(pairTokens.expiresAt, now)))
    .get();
  if (!row || !timingSafeEqual(digestBuf(row.codeHash), digestBuf(h))) return null;
  return row;
}

/** Returns the active pair-token row if `raw` is a valid, unused, unexpired long token or 6-char code. */
export function findValidPairToken(db: DB, raw: string, now = Date.now()) {
  if (PAIR_TOKEN_RE.test(raw)) {
    const h = digestHex(raw);
    const row = db.select().from(pairTokens).where(eq(pairTokens.tokenHash, h)).get();
    if (!row) return null;
    if (!timingSafeEqual(digestBuf(row.tokenHash), digestBuf(h))) return null;
    if (row.usedAt !== null || row.expiresAt <= now) return null;
    return row;
  }
  return findValidPairCode(db, raw, now);
}

/** Atomically consumes a valid single-use pairing code and records the paired host id. */
export function consumePairCode(db: DB, rawCode: string, hostId: string, now = Date.now()): boolean {
  const row = findValidPairCode(db, rawCode, now);
  if (!row) return false;
  const res = db
    .update(pairTokens)
    .set({ usedAt: now, hostId })
    .where(and(eq(pairTokens.id, row.id), isNull(pairTokens.usedAt), gt(pairTokens.expiresAt, now)))
    .run();
  return res.changes > 0;
}

/** Atomically consumes a valid single-use pairing token (or 6-char code) and records the paired host id. */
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
