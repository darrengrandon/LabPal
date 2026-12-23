import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { blockedReason, guardedLookup, assertAllowedHost } from '@/server/net/egress';
import { checkHttp } from '@/server/monitor/checks/http';
import { checkTcp } from '@/server/monitor/checks/tcp';
import { sendAlert } from '@/server/notify/dispatch';

const httpCfg = (url: string) => ({ url, method: 'GET' as const, expectedStatus: '200-299', keyword: '', sslExpiryDays: 0, ignoreTls: false });
const DENY = { allowLinkLocal: false };

describe('blockedReason', () => {
  it.each(['169.254.169.254', '169.254.0.1', '169.254.255.255', 'fe80::1', 'FE80::abcd%eth0', 'fd00:ec2::254', '::ffff:169.254.169.254', '[fe80::1]'])('blocks %s', (ip) => {
    expect(blockedReason(ip)).toMatch(/link-local/);
  });
  it.each(['127.0.0.1', '10.0.0.1', '192.168.1.1', '172.16.0.1', '100.100.100.100', '100.64.0.1', '::1', 'fd12:3456::1', '8.8.8.8', '0.0.0.0', 'not-an-ip'])('allows %s (LAN, loopback, Tailscale, internet)', (ip) => {
    expect(blockedReason(ip)).toBeNull();
  });
});

describe('guardedLookup (connect time, so DNS rebinding cannot slip past a save-time check)', () => {
  const fake = (addrs: string[]) =>
    ((_h: string, opts: { all?: boolean }, cb: (e: Error | null, a: unknown, f?: number) => void) =>
      opts?.all ? cb(null, addrs.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }))) : cb(null, addrs[0], addrs[0]!.includes(':') ? 6 : 4)) as never;

  const run = (lookup: ReturnType<typeof guardedLookup>, all: boolean) =>
    new Promise<{ err: Error | null; addr: unknown }>((resolve) => (lookup as unknown as (h: string, o: object, cb: (e: Error | null, a: unknown) => void) => void)('metadata.example', { all }, (err, addr) => resolve({ err, addr })));

  it('refuses a name resolving to a link-local address, in both lookup forms', async () => {
    for (const all of [false, true]) {
      const r = await run(guardedLookup(false, fake(['169.254.169.254'])), all);
      expect(r.err?.message).toMatch(/169\.254\.169\.254 is link-local/);
    }
  });

  it('refuses when any of several answers is link-local', async () => {
    const r = await run(guardedLookup(false, fake(['10.0.0.5', 'fe80::1'])), true);
    expect(r.err).not.toBeNull();
  });

  it('passes ordinary answers through, and link-local ones when allowed', async () => {
    expect((await run(guardedLookup(false, fake(['10.0.0.5'])), false)).addr).toBe('10.0.0.5');
    expect((await run(guardedLookup(true, fake(['169.254.169.254'])), false)).err).toBeNull();
  });
});

describe('checks and alerts', () => {
  let server: http.Server;
  let port = 0;
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === '/redirect') res.writeHead(302, { location: 'http://169.254.169.254/latest/meta-data/' }).end();
      else res.writeHead(200).end('ok');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => server.close());

  it('HTTP check: a metadata URL is refused before connecting', async () => {
    const r = await checkHttp(httpCfg('http://169.254.169.254/latest/meta-data/'), 2000, Date.now, DENY);
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/link-local/);
  });

  it('HTTP check: a redirect to metadata is refused at that hop', async () => {
    const r = await checkHttp(httpCfg(`http://127.0.0.1:${port}/redirect`), 2000, Date.now, DENY);
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/link-local/);
  });

  it('HTTP check: loopback and LAN targets still work (homelab monitoring is the point)', async () => {
    const r = await checkHttp(httpCfg(`http://localhost:${port}/`), 2000, Date.now, DENY);
    expect(r).toMatchObject({ ok: true, message: 'HTTP 200' });
  });

  it('TCP check: metadata refused, loopback fine', async () => {
    expect((await checkTcp({ host: '169.254.169.254', port: 80 }, 2000, DENY)).message).toMatch(/link-local/);
    expect((await checkTcp({ host: 'fe80::1', port: 80 }, 2000, DENY)).message).toMatch(/link-local/);
    expect((await checkTcp({ host: '127.0.0.1', port }, 2000, DENY)).ok).toBe(true);
  });

  it('alerts: a webhook at a metadata address is never fetched; redirects are not followed', async () => {
    const fetchImpl = vi.fn(async () => new Response('ok'));
    const msg = { kind: 'down' as const, monitorName: 'm', target: 't', detail: 'd', time: 0 };
    const r = await sendAlert({ type: 'webhook', config: { url: 'http://169.254.169.254/hook' }, name: 'w' }, msg, fetchImpl as unknown as typeof fetch, 2000, DENY);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/link-local/);
    expect(fetchImpl).not.toHaveBeenCalled();
    await sendAlert({ type: 'webhook', config: { url: `http://127.0.0.1:${port}/hook` }, name: 'w' }, msg, fetchImpl as unknown as typeof fetch, 2000, DENY);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].redirect).toBe('manual');
  });

  it('assertAllowedHost resolves names before an alert is sent', async () => {
    await expect(assertAllowedHost('meta.example', false, async () => ['169.254.169.254'])).rejects.toThrow(/link-local/);
    await expect(assertAllowedHost('meta.example', true, async () => ['169.254.169.254'])).resolves.toBeUndefined();
    await expect(assertAllowedHost('lan.example', false, async () => ['192.168.1.2'])).resolves.toBeUndefined();
  });
});
