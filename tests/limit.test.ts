import { describe, expect, it } from 'vitest';
import { clientKey, Limiter, PEER_HEADER } from '@/server/auth/limit';

const h = (o: Record<string, string>) => new Headers(o);

describe('clientKey: whom to rate-limit', () => {
  it('uses the socket address pinned by the server preload, never client headers', () => {
    const headers = h({ [PEER_HEADER]: '192.168.1.40', 'x-forwarded-for': '10.9.9.9', 'x-real-ip': '10.8.8.8' });
    expect(clientKey(headers, { peer: true, trustProxy: 0 })).toBe('192.168.1.40');
  });

  it('rotating X-Forwarded-For does not create new buckets', () => {
    const keys = new Set(['1.1.1.1', '2.2.2.2', '3.3.3.3, 4.4.4.4'].map((x) => clientKey(h({ [PEER_HEADER]: '192.168.1.40', 'x-forwarded-for': x }), { peer: true, trustProxy: 0 })));
    expect(keys.size).toBe(1);
  });

  it('without the preload (next dev) a client-sent peer header is not trusted: one shared bucket', () => {
    expect(clientKey(h({ [PEER_HEADER]: '6.6.6.6', 'x-forwarded-for': '7.7.7.7' }), { peer: false, trustProxy: 0 })).toBe('local');
  });

  it('behind N trusted proxies, the entry the outermost trusted proxy appended is the client', () => {
    // client → proxy A (appends client) → proxy B (appends A) → LabPal
    const headers = h({ [PEER_HEADER]: '172.18.0.2', 'x-forwarded-for': 'spoofed, 203.0.113.7, 172.18.0.5' });
    expect(clientKey(headers, { peer: true, trustProxy: 2 })).toBe('203.0.113.7');
    expect(clientKey(h({ [PEER_HEADER]: '172.18.0.2', 'x-forwarded-for': 'spoofed, 203.0.113.7' }), { peer: true, trustProxy: 1 })).toBe('203.0.113.7');
    // Fewer entries than trusted hops: fall back to the peer (the header was not built by our proxies).
    expect(clientKey(h({ [PEER_HEADER]: '172.18.0.2' }), { peer: true, trustProxy: 1 })).toBe('172.18.0.2');
  });

  it('normalises IPv4-mapped IPv6 and groups IPv6 by /64 (one host can rotate inside its /64)', () => {
    expect(clientKey(h({ [PEER_HEADER]: '::ffff:192.168.1.40' }), { peer: true, trustProxy: 0 })).toBe('192.168.1.40');
    const a = clientKey(h({ [PEER_HEADER]: '2001:db8:1:2::1' }), { peer: true, trustProxy: 0 });
    const b = clientKey(h({ [PEER_HEADER]: '2001:db8:1:2:ffff:eeee:dddd:cccc' }), { peer: true, trustProxy: 0 });
    const c = clientKey(h({ [PEER_HEADER]: '2001:db8:1:3::1' }), { peer: true, trustProxy: 0 });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toBe('2001:db8:1:2::/64');
  });

  it('junk in the headers never becomes a key', () => {
    expect(clientKey(h({ [PEER_HEADER]: 'not-an-ip' }), { peer: true, trustProxy: 0 })).toBe('local');
    expect(clientKey(h({ [PEER_HEADER]: '10.0.0.2', 'x-forwarded-for': '<script>' }), { peer: true, trustProxy: 1 })).toBe('10.0.0.2');
  });
});

describe('Limiter', () => {
  const rule = { limit: 3, windowMs: 60_000, maxBackoffMs: 8 * 60_000 };

  it('allows up to the limit in a window, then blocks for the window', () => {
    const l = new Limiter(rule);
    for (let i = 0; i < 3; i++) {
      expect(l.retryAfter('a', 1000)).toBe(0);
      l.hit('a', 1000);
    }
    expect(l.retryAfter('a', 1000)).toBeGreaterThan(0);
    expect(l.retryAfter('b', 1000)).toBe(0); // other clients unaffected
    expect(l.retryAfter('a', 1000 + 60_000)).toBe(0);
  });

  it('backs off exponentially on repeated lockouts, up to the cap', () => {
    const l = new Limiter(rule);
    let now = 0;
    const lockouts: number[] = [];
    for (let round = 0; round < 6; round++) {
      while (l.retryAfter('a', now) === 0) l.hit('a', now);
      const wait = l.retryAfter('a', now);
      lockouts.push(wait);
      now += wait;
    }
    expect(lockouts).toEqual([60_000, 120_000, 240_000, 480_000, 480_000, 480_000]);
  });

  it('clear() (a successful sign-in) forgets the client', () => {
    const l = new Limiter(rule);
    for (let i = 0; i < 3; i++) l.hit('a', 0);
    expect(l.retryAfter('a', 0)).toBeGreaterThan(0);
    l.clear('a');
    expect(l.retryAfter('a', 0)).toBe(0);
  });

  it('forgets idle clients and never holds more than maxKeys entries', () => {
    const l = new Limiter({ ...rule, maxKeys: 100 });
    for (let i = 0; i < 1000; i++) l.hit(`k${i}`, i);
    expect(l.size).toBeLessThanOrEqual(100);
    l.hit('late', 10 * 60 * 60_000);
    expect(l.size).toBe(1); // everything else idle past the backoff cap
  });
});
