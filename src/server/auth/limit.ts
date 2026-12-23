import 'server-only';
import { shared } from '@/server/global';
import net from 'node:net';
import { env } from '../env';

/**
 * Header carrying the TCP peer address. `scripts/peer.mjs` (preloaded by the production
 * server) overwrites it on every request, so a client cannot choose it; without the preload
 * it is ignored.
 */
export const PEER_HEADER = 'x-labpal-peer';

function expand6(ip: string): number[] | null {
  let s = ip;
  const v4 = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(s);
  if (v4) {
    const [a, b, c, d] = v4.slice(1).map(Number) as [number, number, number, number];
    s = s.slice(0, -v4[0].length) + `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head, tail] = s.split('::') as [string, string | undefined];
  const hs = head ? head.split(':') : [];
  const ts = tail ? tail.split(':') : [];
  const fill = tail === undefined ? 0 : 8 - hs.length - ts.length;
  const groups = [...hs, ...Array<string>(Math.max(0, fill)).fill('0'), ...ts].map((g) => parseInt(g, 16));
  return groups.length === 8 && groups.every((g) => Number.isInteger(g) && g >= 0 && g <= 0xffff) ? groups : null;
}

/** IPv4 as is; IPv4-mapped IPv6 as IPv4; other IPv6 as its /64 (one host owns a whole /64). */
export function normalizeIp(raw: string): string | null {
  const s = raw.trim().replace(/^\[|\]$/g, '').replace(/%.*$/, '');
  if (net.isIPv4(s)) return s;
  if (!net.isIPv6(s)) return null;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(s);
  if (mapped) return mapped[1] ?? null;
  const g = expand6(s);
  return g ? `${g.slice(0, 4).map((x) => x.toString(16)).join(':')}::/64` : null;
}

/**
 * The client a request is counted against. Only addresses the server or a trusted proxy wrote
 * count: the pinned TCP peer, or with `TRUST_PROXY=N` the X-Forwarded-For entry appended by the
 * outermost of N trusted proxies. Anything else falls back to one shared bucket.
 */
export function clientKey(headers: Headers, opts = { peer: env().peerHeader, trustProxy: env().trustProxy }): string {
  const peer = opts.peer ? normalizeIp(headers.get(PEER_HEADER) ?? '') : null;
  if (!peer) return 'local';
  if (opts.trustProxy > 0) {
    const list = (headers.get('x-forwarded-for') ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    if (list.length >= opts.trustProxy) {
      const client = normalizeIp(list[list.length - opts.trustProxy] ?? '');
      if (client) return client;
    }
  }
  return peer;
}

export type LimitRule = { limit: number; windowMs: number; maxBackoffMs: number; maxKeys?: number };
type Entry = { n: number; start: number; until: number; strikes: number; last: number };

/**
 * Counts hits per key in a window; reaching `limit` locks the key out for `windowMs`, doubling
 * with every further lockout up to `maxBackoffMs`. Idle keys are forgotten; at most `maxKeys`
 * are held (oldest evicted first).
 */
export class Limiter {
  private map = new Map<string, Entry>();
  private lastPrune = 0;
  constructor(private rule: LimitRule) {}

  get size() {
    return this.map.size;
  }

  /** Milliseconds until `key` may try again; 0 when allowed now. */
  retryAfter(key: string, now = Date.now()): number {
    const e = this.map.get(key);
    return e ? Math.max(0, e.until - now) : 0;
  }

  hit(key: string, now = Date.now()) {
    const { limit, windowMs, maxBackoffMs } = this.rule;
    this.prune(now);
    let e = this.map.get(key);
    if (!e) {
      e = { n: 0, start: now, until: 0, strikes: 0, last: now };
      this.map.set(key, e);
    }
    if (now - e.start >= windowMs && e.until <= now) {
      e.n = 0;
      e.start = now;
    }
    e.n++;
    e.last = now;
    if (e.n >= limit) {
      e.until = now + Math.min(windowMs * 2 ** e.strikes, maxBackoffMs);
      e.strikes++;
      e.n = 0;
      e.start = now;
    }
  }

  clear(key: string) {
    this.map.delete(key);
  }

  private prune(now: number) {
    const { windowMs, maxBackoffMs, maxKeys = 10_000 } = this.rule;
    if (now - this.lastPrune >= windowMs) {
      this.lastPrune = now;
      const idle = Math.max(windowMs, maxBackoffMs);
      for (const [k, e] of this.map) if (e.until <= now && now - e.last > idle) this.map.delete(k);
    }
    for (const k of this.map.keys()) {
      if (this.map.size < maxKeys) break;
      this.map.delete(k);
    }
  }
}

/** Process-wide named limiters (route bundles share them through globalThis). */
const limiters = shared('limiters', () => new Map<string, Limiter>());
export function limiter(name: string, rule: LimitRule): Limiter {
  const all = limiters;
  let l = all.get(name);
  if (!l) {
    l = new Limiter(rule);
    all.set(name, l);
  }
  return l;
}
