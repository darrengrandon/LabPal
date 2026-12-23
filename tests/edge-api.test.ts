import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Edge cases at the route level: hostile ids and bodies must give 4xx, never a 500 or a hang.
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'labpal-edge-'));
Object.assign(process.env, { DEMO_MODE: 'true', DATA_DIR: path.join(base, 'data'), STORAGE_ROOT: path.join(base, 'files'), LABPAL_NO_BACKGROUND: '1' });
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

type Ctx = { params: Promise<Record<string, string>> };
type Handler = (req: Request, ctx: Ctx) => Promise<Response>;
type Mod = Record<string, Handler | unknown>;
const load = async (p: string) => (await import(/* @vite-ignore */ `@/app/api/${p}/route`)) as Mod;
const req = (method: string, body?: BodyInit, headers: Record<string, string> = { 'content-type': 'application/json' }) =>
  new Request('http://lab.local/api/x', { method, body, headers, duplex: 'half' } as RequestInit);

const BAD_IDS = ['abc', '-1', '0', '1.5', '1e3', '0x10', ' 5', '5 ', '+5', '99999999999999999999', '9007199254740993', 'NaN', 'Infinity', '', '%00', '1;DROP TABLE monitors', '../1', '１'];
const NUMERIC = ['monitors/[id]', 'monitors/[id]/run', 'channels/[id]', 'incidents/[id]', 'maintenance/[id]'];
const SMALL_BODY = JSON.stringify({ name: 'x' });

const mods: Record<string, Mod> = {};
beforeAll(async () => {
  for (const r of [...NUMERIC, 'hosts/[id]', 'racks/[id]', 'badge/[monitorId]', 'monitors', 'channels', 'maintenance', 'racks', 'settings', 'auth/login']) mods[r] = await load(r);
  // Seed the demo database through a first read.
  await (mods['monitors']!.GET as Handler)(req('GET'), { params: Promise.resolve({}) });
});

describe('invalid ids', () => {
  it('numeric id routes: 400 for anything but a plain positive safe integer, for every method', async () => {
    for (const r of NUMERIC) {
      for (const [method, h] of Object.entries(mods[r]!)) {
        if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(method)) continue;
        for (const id of BAD_IDS) {
          const res = await (h as Handler)(req(method, method === 'GET' || method === 'DELETE' ? undefined : SMALL_BODY), { params: Promise.resolve({ id }) });
          expect(res.status, `${method} ${r} id=${JSON.stringify(id)}`).toBe(400);
        }
      }
    }
  });

  it('well-formed ids that do not exist: 404, not 500', async () => {
    for (const r of NUMERIC) {
      for (const [method, h] of Object.entries(mods[r]!)) {
        if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(method)) continue;
        const res = await (h as Handler)(req(method, method === 'GET' || method === 'DELETE' ? undefined : SMALL_BODY), { params: Promise.resolve({ id: '987654' }) });
        // DELETE is idempotent: removing what is already gone may succeed.
        expect(method === 'DELETE' ? [200, 404] : [400, 404], `${method} ${r} → ${res.status}`).toContain(res.status);
      }
    }
  });

  it('host, rack and badge ids (strings): hostile values are 4xx, or an idempotent DELETE', async () => {
    for (const id of [...BAD_IDS, 'x'.repeat(5000), '<script>']) {
      for (const r of ['hosts/[id]', 'racks/[id]']) {
        for (const m of ['PATCH', 'DELETE']) {
          const res = await (mods[r]![m] as Handler)(req(m, m === 'PATCH' ? JSON.stringify({ name: 'n' }) : undefined), { params: Promise.resolve({ id }) });
          const ok = m === 'DELETE' ? res.status === 200 || (res.status >= 400 && res.status < 500) : res.status >= 400 && res.status < 500;
          expect(ok, `${m} ${r} ${JSON.stringify(id).slice(0, 30)} → ${res.status}`).toBe(true);
        }
      }
      const b = await (mods['badge/[monitorId]']!.GET as Handler)(req('GET'), { params: Promise.resolve({ monitorId: id }) });
      expect(b.status).toBe(404);
    }
  });
});

describe('bodies', () => {
  // (auth/password is refused outright in demo mode; its body cap is the same `body()`.)
  const posts = [['monitors', 'POST'], ['channels', 'POST'], ['maintenance', 'POST'], ['racks', 'POST'], ['settings', 'PATCH'], ['auth/login', 'POST']] as const;

  it('malformed JSON is a 400 "Invalid JSON", not a 500', async () => {
    for (const [r, m] of posts) {
      const h = mods[r]![m] as Handler | undefined;
      if (!h) continue;
      for (const b of ['{', '{"a":', 'nul', '\u0000', '[]]', '{"name":"x"}garbage']) {
        const res = await h(req(m, b), { params: Promise.resolve({}) });
        expect(res.status, `${m} ${r} ${JSON.stringify(b)}`).toBe(400);
        expect(((await res.json()) as { error: string }).error).toBe('Invalid JSON');
      }
    }
  });

  it('wrong shapes are 400 with field errors', async () => {
    for (const [r, m] of posts) {
      const h = mods[r]![m] as Handler | undefined;
      if (!h) continue;
      // Settings is an all-optional PATCH: an object with no known keys is a valid no-op.
      const objects = r === 'settings' ? [] : [JSON.stringify({ name: 1e400 }), '{"__proto__":{"admin":true}}'];
      for (const b of ['[]', '"str"', '42', 'null', ...objects]) {
        const res = await h(req(m, b), { params: Promise.resolve({}) });
        expect(res.status, `${m} ${r} ${b}`).toBe(400);
      }
    }
  });

  it('oversized JSON is refused with 413 while streaming, declared or not', async () => {
    const big = JSON.stringify({ name: 'x'.repeat(2 * 1024 * 1024) });
    for (const [r, m] of posts) {
      const h = mods[r]![m] as Handler | undefined;
      if (!h) continue;
      const declared = await h(req(m, big, { 'content-type': 'application/json', 'content-length': String(big.length) }), { params: Promise.resolve({}) });
      expect(declared.status, `${m} ${r} declared`).toBe(413);
      const stream = new ReadableStream<Uint8Array>({
        pull(c) {
          c.enqueue(new TextEncoder().encode(big.slice(0, 64 * 1024)));
        },
      }); // endless: a cap must stop it
      const streamed = await h(req(m, stream), { params: Promise.resolve({}) });
      expect(streamed.status, `${m} ${r} streamed`).toBe(413);
    }
  });
});
