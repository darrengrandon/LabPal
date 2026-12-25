import { createDecipheriv, createECDH, createPublicKey, createVerify, hkdfSync, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDb, type DB } from '@/server/db';
import { buildVapidAuthHeader, encryptWebPushPayload, ensureVapidKeys, listSubscriptions, removeSubscription, saveSubscription, sendPushToAll } from '@/server/push/webpush';

let dir: string;
let db: DB;
let close: () => void;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'labpal-push-'));
  const o = openDb(path.join(dir, 't.db'));
  db = o.db;
  close = () => o.sqlite.close();
});

afterEach(() => {
  close();
  fs.rmSync(dir, { recursive: true, force: true });
});

function makeClientKeys() {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return {
    ecdh,
    p256dh: ecdh.getPublicKey(undefined, 'uncompressed').toString('base64url'),
    auth: randomBytes(16).toString('base64url'),
  };
}

function decryptAes128Gcm(packet: Buffer, client: ReturnType<typeof makeClientKeys>): string {
  const salt = packet.subarray(0, 16);
  const rs = packet.readUInt32BE(16);
  expect(rs).toBe(4096);
  const idLen = packet[20]!;
  expect(idLen).toBe(65);
  const serverPub = packet.subarray(21, 21 + idLen);
  const cipherAndTag = packet.subarray(21 + idLen);
  const ciphertext = cipherAndTag.subarray(0, cipherAndTag.length - 16);
  const tag = cipherAndTag.subarray(cipherAndTag.length - 16);

  const clientPub = client.ecdh.getPublicKey(undefined, 'uncompressed');
  const shared = client.ecdh.computeSecret(serverPub);
  const authSecret = Buffer.from(client.auth, 'base64url');
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0', 'utf8'), clientPub, serverPub]);
  const ikm = Buffer.from(hkdfSync('sha256', shared, authSecret, keyInfo, 32));
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0', 'utf8'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0', 'utf8'), 12));

  const decipher = createDecipheriv('aes-128-gcm', cek, nonce);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  expect(plain[plain.length - 1]).toBe(0x02);
  return plain.subarray(0, plain.length - 1).toString('utf8');
}

describe('VAPID Web Push', () => {
  it('generates and persists a P-256 VAPID keypair across calls', () => {
    const a = ensureVapidKeys(db);
    const b = ensureVapidKeys(db);
    expect(b).toEqual(a);
    expect(Buffer.from(a.publicKey, 'base64url').length).toBe(65);
    expect(Buffer.from(a.publicKey, 'base64url')[0]).toBe(0x04);
  });

  it('signs a valid ES256 VAPID JWT Authorization header', () => {
    const keys = ensureVapidKeys(db);
    const header = buildVapidAuthHeader('https://fcm.googleapis.com/fcm/send/abc', keys, 'mailto:test@example.com', 1_700_000_000);
    const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header);
    expect(m).not.toBeNull();
    const [, h, p, sig, k] = m!;
    expect(k).toBe(keys.publicKey);
    expect(JSON.parse(Buffer.from(p!, 'base64url').toString('utf8'))).toEqual({
      aud: 'https://fcm.googleapis.com',
      exp: 1_700_043_200,
      sub: 'mailto:test@example.com',
    });
    const pubJwk = { kty: 'EC', crv: 'P-256', x: keys.privateKeyJwk.x, y: keys.privateKeyJwk.y };
    const pubObj = createPublicKey({ key: pubJwk, format: 'jwk' });
    const v = createVerify('sha256');
    v.update(`${h}.${p}`);
    expect(v.verify({ key: pubObj, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig!, 'base64url'))).toBe(true);
  });

  it('encrypts payloads using RFC 8291 aes128gcm that decrypt back identically', () => {
    const client = makeClientKeys();
    const message = JSON.stringify({ title: 'MinIO S3 down', body: 'TCP 9000 refused', url: '/monitors/1' });
    const encrypted = encryptWebPushPayload(message, client.p256dh, client.auth);
    expect(decryptAes128Gcm(encrypted, client)).toBe(message);
  });

  it('saves, updates, removes subscriptions, simulates in demo mode, and prunes 410 Gone endpoints', async () => {
    const c1 = makeClientKeys();
    const c2 = makeClientKeys();
    const saved = saveSubscription(db, { endpoint: 'https://example.com/push/1', p256dh: c1.p256dh, auth: c1.auth, userAgent: 'TestBrowser' });
    expect(saved.count).toBe(1);
    saveSubscription(db, { endpoint: 'https://example.com/push/2', p256dh: c2.p256dh, auth: c2.auth });
    expect(listSubscriptions(db)).toHaveLength(2);

    // Demo mode never calls fetch
    const fetchSpy = vi.fn(async () => new Response(null, { status: 201 }));
    const demoRes = await sendPushToAll(db, { title: 'Hi', body: 'Test' }, { demo: true, fetchImpl: fetchSpy as unknown as typeof fetch });
    expect(demoRes).toMatchObject({ simulated: true, sent: 0, count: 2 });
    expect(fetchSpy).not.toHaveBeenCalled();

    // Real send: first returns 201, second returns 410 Gone and gets removed
    const fetchMixed = vi.fn(async (url: string | URL | Request) => {
      return String(url).endsWith('/2') ? new Response(null, { status: 410 }) : new Response(null, { status: 201 });
    });
    const res = await sendPushToAll(db, { title: 'Alert', body: 'Ping!' }, { demo: false, fetchImpl: fetchMixed as unknown as typeof fetch, allowLinkLocal: true });
    expect(res).toEqual({ sent: 1, failed: 1, removed: 1, simulated: false, count: 1 });
    expect(listSubscriptions(db).map((s) => s.endpoint)).toEqual(['https://example.com/push/1']);

    expect(removeSubscription(db, 'https://example.com/push/1')).toEqual({ removed: true, count: 0 });
    expect(removeSubscription(db, 'https://example.com/push/1')).toEqual({ removed: false, count: 0 });
  });
});
