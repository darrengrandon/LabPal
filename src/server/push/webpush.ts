import 'server-only';
import { createCipheriv, createECDH, createHash, createPrivateKey, createSign, generateKeyPairSync, hkdfSync, randomBytes, type JsonWebKey as CryptoJsonWebKey } from 'node:crypto';
import { count, desc, eq } from 'drizzle-orm';
import type { DB } from '../db';
import { pushSubscriptions, type PushSubscriptionRow } from '../db/schema';
import { getSetting, setSetting } from '../db/settings';
import { assertAllowedHost } from '../net/egress';

export type VapidKeys = { publicKey: string; privateKeyJwk: CryptoJsonWebKey };

export type PushPayload = {
  title: string;
  body: string;
  tag?: string;
  url?: string;
  severity?: 'info' | 'warn' | 'error';
};

export type PushSendSummary = {
  sent: number;
  failed: number;
  removed: number;
  simulated: boolean;
  count: number;
};

const b64u = (buf: Buffer | Uint8Array) => Buffer.from(buf).toString('base64url');

/** Ensures a P-256 VAPID keypair exists in SQLite settings, generating one on first use. */
export function ensureVapidKeys(db: DB): VapidKeys {
  const pub = getSetting(db, 'vapidPublicKey');
  const privRaw = getSetting(db, 'vapidPrivateKey');
  if (pub && privRaw) {
    try {
      const privateKeyJwk = JSON.parse(privRaw) as CryptoJsonWebKey;
      if (privateKeyJwk.kty === 'EC' && privateKeyJwk.crv === 'P-256' && privateKeyJwk.d) {
        return { publicKey: pub, privateKeyJwk };
      }
    } catch {
      // Regenerate below if corrupted.
    }
  }
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = privateKey.export({ format: 'jwk' });
  const x = Buffer.from(jwk.x!, 'base64url');
  const y = Buffer.from(jwk.y!, 'base64url');
  const uncompressed = Buffer.concat([Buffer.from([0x04]), x, y]);
  const publicKey = b64u(uncompressed);
  setSetting(db, 'vapidPublicKey', publicKey);
  setSetting(db, 'vapidPrivateKey', JSON.stringify(jwk));
  return { publicKey, privateKeyJwk: jwk };
}

/** Builds RFC 8292 VAPID Authorization header (`vapid t=<jwt>, k=<pub>`). Pure. */
export function buildVapidAuthHeader(endpoint: string, keys: VapidKeys, subject = 'mailto:labpal@localhost', nowSec = Math.floor(Date.now() / 1000)): string {
  const aud = new URL(endpoint).origin;
  const header = b64u(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u(Buffer.from(JSON.stringify({ aud, exp: nowSec + 43_200, sub: subject })));
  const unsigned = `${header}.${claims}`;
  const keyObj = createPrivateKey({ key: keys.privateKeyJwk, format: 'jwk' });
  const signer = createSign('sha256');
  signer.update(unsigned);
  const sig = signer.sign({ key: keyObj, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${unsigned}.${b64u(sig)}, k=${keys.publicKey}`;
}

/**
 * Encrypts a UTF-8 Web Push payload using RFC 8291 (`aes128gcm`) and RFC 8188 content encoding.
 * Pure Node crypto (zero dependencies).
 */
export function encryptWebPushPayload(payload: string, p256dh: string, auth: string, opts?: { salt?: Buffer; serverPrivate?: Buffer }): Buffer {
  const clientPub = Buffer.from(p256dh, 'base64url');
  const authSecret = Buffer.from(auth, 'base64url');
  if (clientPub.length !== 65 || clientPub[0] !== 0x04) throw new Error('Invalid push p256dh public key');
  if (authSecret.length !== 16) throw new Error('Invalid push auth secret');

  const ecdh = createECDH('prime256v1');
  if (opts?.serverPrivate) ecdh.setPrivateKey(opts.serverPrivate);
  else ecdh.generateKeys();
  const serverPub = ecdh.getPublicKey(undefined, 'uncompressed');
  const sharedSecret = ecdh.computeSecret(clientPub);
  const salt = opts?.salt ?? randomBytes(16);

  // RFC 8291 Section 3.3 key derivation.
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0', 'utf8'), clientPub, serverPub]);
  const ikm = Buffer.from(hkdfSync('sha256', sharedSecret, authSecret, keyInfo, 32));
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0', 'utf8'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0', 'utf8'), 12));

  // Single-record payload with delimiter 0x02 (last record).
  const plaintext = Buffer.concat([Buffer.from(payload, 'utf8'), Buffer.from([0x02])]);
  const cipher = createCipheriv('aes-128-gcm', cek, nonce);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);

  // RFC 8188 header: salt (16) || rs (4, uint32BE = 4096) || idlen (1) || keyid (65)
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096, 0);
  const idlen = Buffer.from([serverPub.length]);
  return Buffer.concat([salt, rs, idlen, serverPub, ciphertext]);
}

export function subscriptionCount(db: DB): number {
  return db.select({ n: count() }).from(pushSubscriptions).get()?.n ?? 0;
}

export function listSubscriptions(db: DB): PushSubscriptionRow[] {
  return db.select().from(pushSubscriptions).orderBy(desc(pushSubscriptions.createdAt)).all();
}

export function saveSubscription(db: DB, input: { endpoint: string; p256dh: string; auth: string; userAgent?: string }, now = Date.now()): { id: string; count: number } {
  const id = createHash('sha256').update(input.endpoint).digest('hex').slice(0, 24);
  db.insert(pushSubscriptions)
    .values({
      id,
      endpoint: input.endpoint,
      p256dh: input.p256dh,
      auth: input.auth,
      userAgent: (input.userAgent ?? '').slice(0, 240),
      createdAt: now,
      lastSentAt: null,
    })
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: {
        p256dh: input.p256dh,
        auth: input.auth,
        userAgent: (input.userAgent ?? '').slice(0, 240),
      },
    })
    .run();
  return { id, count: subscriptionCount(db) };
}

export function removeSubscription(db: DB, endpoint: string): { removed: boolean; count: number } {
  const res = db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint)).run();
  return { removed: res.changes > 0, count: subscriptionCount(db) };
}

/** Sends a VAPID-signed encrypted Web Push ping to all stored subscriptions. */
export async function sendPushToAll(
  db: DB,
  payload: PushPayload,
  opts: { fetchImpl?: typeof fetch; demo?: boolean; allowLinkLocal?: boolean; now?: number } = {},
): Promise<PushSendSummary> {
  const subs = listSubscriptions(db);
  if (opts.demo) {
    return { sent: 0, failed: 0, removed: 0, simulated: true, count: subs.length };
  }
  if (subs.length === 0) {
    return { sent: 0, failed: 0, removed: 0, simulated: false, count: 0 };
  }
  const keys = ensureVapidKeys(db);
  const fetchFn = opts.fetchImpl ?? fetch;
  const allowLinkLocal = opts.allowLinkLocal ?? getSetting(db, 'allowLinkLocal');
  const now = opts.now ?? Date.now();
  const bodyJson = JSON.stringify({
    title: payload.title,
    body: payload.body,
    tag: payload.tag ?? 'labpal-ping',
    url: payload.url ?? '/',
    severity: payload.severity ?? 'info',
  });

  let sent = 0;
  let failed = 0;
  let removed = 0;

  for (const sub of subs) {
    try {
      const u = new URL(sub.endpoint);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('Invalid push endpoint protocol');
      await assertAllowedHost(u.hostname, allowLinkLocal);
      const encrypted = encryptWebPushPayload(bodyJson, sub.p256dh, sub.auth);
      const authHeader = buildVapidAuthHeader(sub.endpoint, keys, 'mailto:labpal@localhost', Math.floor(now / 1000));
      const res = await fetchFn(sub.endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/octet-stream',
          'content-encoding': 'aes128gcm',
          'content-length': String(encrypted.byteLength),
          authorization: authHeader,
          ttl: '3600',
        },
        body: new Uint8Array(encrypted),
        redirect: 'manual',
        signal: AbortSignal.timeout(10_000),
      });
      if (res.status === 404 || res.status === 410) {
        db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id)).run();
        removed++;
        failed++;
      } else if (res.ok) {
        db.update(pushSubscriptions).set({ lastSentAt: now }).where(eq(pushSubscriptions.id, sub.id)).run();
        sent++;
      } else {
        failed++;
      }
    } catch {
      failed++;
    }
  }

  return { sent, failed, removed, simulated: false, count: subscriptionCount(db) };
}
