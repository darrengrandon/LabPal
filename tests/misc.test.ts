import http from 'node:http';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { detectArchetype, hostIdFrom } from '@/server/hosts/archetype';
import { heatLevel, hostStatus } from '@/server/hosts/status';
import { checkHttp, statusMatcher } from '@/server/monitor/checks/http';
import { checkTcp } from '@/server/monitor/checks/tcp';
import { parsePingTime } from '@/server/monitor/checks/ping';
import { describeTarget } from '@/server/monitor/checks';
import { monitorInput, ingestSchema, channelInput } from '@/lib/schemas';
import { hashPassword, verifyPassword } from '@/server/auth/password';
import { createSessionToken, verifySessionToken } from '@/server/auth/session';
import { cpuPercent, memUsage } from '@/server/docker/stats';
import { fileKind, mimeFor } from '@/lib/filekind';

describe('archetype detection', () => {
  it.each([
    [{ model: 'Raspberry Pi 5 Model B Rev 1.0' }, 'sbc'],
    [{ manufacturer: 'Dell Inc.', model: 'OptiPlex 7080 Micro' }, 'minipc'],
    [{ manufacturer: 'LENOVO', model: 'ThinkCentre M720q Tiny' }, 'minipc'],
    [{ manufacturer: 'Intel', model: 'NUC11TNHi5' }, 'minipc'],
    [{ manufacturer: 'Dell Inc.', model: 'PowerEdge R640' }, 'rack1u'],
    [{ manufacturer: 'Dell Inc.', model: 'PowerEdge R740xd' }, 'rack2u'],
    [{ manufacturer: 'HPE', model: 'ProLiant DL380 Gen10' }, 'rack2u'],
    [{ manufacturer: 'Synology', model: 'DS923+' }, 'nas'],
    [{ manufacturer: 'ASUS', model: 'System Product Name', chassisType: 'Desktop' }, 'tower'],
    [{ manufacturer: 'Supermicro', model: 'X11', chassisType: 'Rack Mount Chassis' }, 'rack1u'],
    [{ arch: 'arm64' }, 'sbc'],
  ] as const)('%j → %s', (info, want) => {
    expect(detectArchetype(info)).toBe(want);
  });
  it('host ids are slugs', () => {
    expect(hostIdFrom('My NAS.local')).toBe('my-nas-local');
    expect(hostIdFrom('***')).toBe('host');
  });
});

describe('host status', () => {
  const t = { cpu: 20, memUsed: 1, memTotal: 4, temp: 40, rx: 0, tx: 0, linkUp: true, uptimeSec: 1, load: null, disks: [] };
  it('up / degraded / down', () => {
    expect(hostStatus(t, 1000, [], 2000)).toBe('up');
    expect(hostStatus({ ...t, temp: 85 }, 1000, [], 2000)).toBe('degraded');
    expect(hostStatus(t, 1000, ['down'], 2000)).toBe('degraded');
    expect(hostStatus(t, 1000, [], 1000 + 61_000)).toBe('down');
    expect(hostStatus(null, 1000, [], 1000)).toBe('down');
  });
  it('heat', () => {
    expect(heatLevel({ ...t, cpu: 30, temp: 40 })).toBe(0);
    expect(heatLevel({ ...t, cpu: 100 })).toBe(1);
    expect(heatLevel({ ...t, temp: 70 })).toBeCloseTo(0.5);
  });
});

describe('checks', () => {
  let server: http.Server;
  let tcp: net.Server;
  let base = '';
  let tcpPort = 0;
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === '/redirect') return res.writeHead(302, { location: '/ok' }).end();
      if (req.url === '/ok') return res.end('status: all good');
      res.writeHead(503).end('nope');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    tcp = net.createServer((s) => s.end());
    await new Promise<void>((r) => tcp.listen(0, '127.0.0.1', r));
    tcpPort = (tcp.address() as AddressInfo).port;
  });
  afterAll(() => {
    server.close();
    tcp.close();
  });
  const cfg = (url: string, extra = {}) => ({ url, method: 'GET' as const, expectedStatus: '200-299', keyword: '', sslExpiryDays: 14, ignoreTls: false, ...extra });

  it('http status, redirects, keyword', async () => {
    expect(await checkHttp(cfg(`${base}/ok`), 2000)).toMatchObject({ ok: true, message: 'HTTP 200' });
    expect(await checkHttp(cfg(`${base}/redirect`), 2000)).toMatchObject({ ok: true });
    expect(await checkHttp(cfg(`${base}/bad`), 2000)).toMatchObject({ ok: false, message: 'HTTP 503, expected 200-299' });
    expect(await checkHttp(cfg(`${base}/bad`, { expectedStatus: '503' }), 2000)).toMatchObject({ ok: true });
    expect(await checkHttp(cfg(`${base}/ok`, { keyword: 'all good' }), 2000)).toMatchObject({ ok: true });
    expect(await checkHttp(cfg(`${base}/ok`, { keyword: 'missing' }), 2000)).toMatchObject({ ok: false });
    expect(await checkHttp(cfg('http://127.0.0.1:1/'), 2000)).toMatchObject({ ok: false, latencyMs: null });
  });

  it('tcp open and closed', async () => {
    expect(await checkTcp({ host: '127.0.0.1', port: tcpPort }, 2000)).toMatchObject({ ok: true });
    expect(await checkTcp({ host: '127.0.0.1', port: 1 }, 2000)).toMatchObject({ ok: false });
  });

  it('status matcher and ping parser', () => {
    const m = statusMatcher('200-299, 301,404');
    expect([200, 299, 301, 404, 300, 500].map(m)).toEqual([true, true, true, true, false, false]);
    expect(parsePingTime('64 bytes from 1.1.1.1: icmp_seq=1 ttl=57 time=12.4 ms')).toBe(12.4);
    expect(parsePingTime('100% packet loss')).toBeNull();
  });

  it('describeTarget', () => {
    expect(describeTarget('tcp', { host: 'nas', port: 445 })).toBe('nas:445');
    expect(describeTarget('dns', { hostname: 'a.lan', recordType: 'MX' })).toBe('a.lan MX');
  });
});

describe('input validation (zod)', () => {
  const base = { name: 'x', intervalSec: 60, retries: 1 };
  it('rejects hosts that look like flags or contain shell characters', () => {
    expect(monitorInput.safeParse({ ...base, type: 'ping', config: { host: '-f' } }).success).toBe(false);
    expect(monitorInput.safeParse({ ...base, type: 'ping', config: { host: 'a;rm -rf /' } }).success).toBe(false);
    expect(monitorInput.safeParse({ ...base, type: 'ping', config: { host: '10.0.0.1' } }).success).toBe(true);
  });
  it('requires http(s) urls and valid ports', () => {
    expect(monitorInput.safeParse({ ...base, type: 'http', config: { url: 'file:///etc/passwd' } }).success).toBe(false);
    expect(monitorInput.safeParse({ ...base, type: 'tcp', config: { host: 'a', port: 70000 } }).success).toBe(false);
    const ok = monitorInput.parse({ ...base, type: 'http', config: { url: 'https://a.lan' } });
    expect(ok.config).toMatchObject({ method: 'GET', expectedStatus: '200-299' });
  });
  it('enforces interval and retry bounds', () => {
    expect(monitorInput.safeParse({ ...base, intervalSec: 2, type: 'ping', config: { host: 'a' } }).success).toBe(false);
    expect(monitorInput.safeParse({ ...base, retries: 99, type: 'ping', config: { host: 'a' } }).success).toBe(false);
  });
  it('validates ingest and channel payloads', () => {
    expect(ingestSchema.safeParse({ hostId: '../x', name: 'a', archetype: 'sbc', telemetry: {} }).success).toBe(false);
    expect(channelInput.safeParse({ name: 'n', type: 'telegram', config: { botToken: 'x', chatId: '1' } }).success).toBe(false);
    expect(channelInput.safeParse({ name: 'n', type: 'ntfy', config: { topic: 'lab' } }).success).toBe(true);
  });
});

describe('auth primitives', () => {
  it('scrypt hash verifies only the right password', () => {
    const h = hashPassword('correct horse');
    expect(verifyPassword('correct horse', h)).toBe(true);
    expect(verifyPassword('wrong', h)).toBe(false);
    expect(verifyPassword('x', 'garbage')).toBe(false);
  });
  it('session tokens expire and resist tampering', () => {
    const tok = createSessionToken('secret', 1000, 5000);
    expect(verifySessionToken('secret', tok, 2000)).toBe(true);
    expect(verifySessionToken('secret', tok, 7000)).toBe(false);
    expect(verifySessionToken('other', tok, 2000)).toBe(false);
    expect(verifySessionToken('secret', tok.replace(/^\d+/, '9999999999999'), 2000)).toBe(false);
    expect(verifySessionToken('secret', undefined)).toBe(false);
  });
});

describe('docker stats + file kinds', () => {
  it('computes cpu and memory like docker stats', () => {
    const s = {
      cpu_stats: { cpu_usage: { total_usage: 2_000 }, system_cpu_usage: 20_000, online_cpus: 4 },
      precpu_stats: { cpu_usage: { total_usage: 1_000 }, system_cpu_usage: 10_000 },
      memory_stats: { usage: 500, limit: 1000, stats: { inactive_file: 100 } },
    };
    expect(cpuPercent(s)).toBeCloseTo(40);
    expect(memUsage(s)).toEqual({ used: 400, limit: 1000 });
    expect(cpuPercent({})).toBeNull();
  });
  it('maps file kinds and safe mimes', () => {
    expect(fileKind('a.PNG')).toBe('image');
    expect(fileKind('Dockerfile')).toBe('code');
    expect(mimeFor('x.html')).toBe('text/plain; charset=utf-8');
    expect(mimeFor('x.pdf')).toBe('application/pdf');
  });
});
