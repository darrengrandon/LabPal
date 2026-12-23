import 'server-only';
import http from 'node:http';
import https from 'node:https';
import type { TLSSocket } from 'node:tls';
import type { HttpConfig } from '@/lib/schemas';
import type { CheckResult } from './types';
import { assertAllowedIp, guardedLookup, type Egress } from '../../net/egress';

const MAX_BODY = 1_000_000;
const MAX_REDIRECTS = 5;

/** "200-299,301" → predicate */
export function statusMatcher(spec: string): (code: number) => boolean {
  const parts = spec.split(',').map((p) => p.trim()).filter(Boolean);
  const ranges = parts.map((p) => {
    const [a, b] = p.split('-').map(Number);
    return [a!, b ?? a!] as const;
  });
  return (code) => ranges.some(([lo, hi]) => code >= lo && code <= hi);
}

type Resp = { status: number; body: string; certValidTo: number | null; location?: string };

function request(url: URL, cfg: HttpConfig, timeoutMs: number, egress: Egress): Promise<Resp> {
  return new Promise((resolve, reject) => {
    assertAllowedIp(url.hostname, egress.allowLinkLocal);
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.request(
      url,
      {
        method: cfg.method,
        timeout: timeoutMs,
        lookup: guardedLookup(egress.allowLinkLocal) as never,
        rejectUnauthorized: !cfg.ignoreTls,
        headers: { 'user-agent': 'LabPal-Monitor/0.1', accept: '*/*' },
      },
      (res) => {
        let certValidTo: number | null = null;
        const sock = res.socket as TLSSocket;
        if (typeof sock.getPeerCertificate === 'function') {
          const cert = sock.getPeerCertificate();
          if (cert && cert.valid_to) certValidTo = Date.parse(cert.valid_to);
        }
        let size = 0;
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => {
          if (size < MAX_BODY && cfg.keyword) chunks.push(c);
          size += c.length;
        });
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString('utf8'),
            certValidTo,
            location: typeof res.headers.location === 'string' ? res.headers.location : undefined,
          }),
        );
        res.on('error', reject);
      },
    );
    req.on('timeout', () => req.destroy(new Error(`Timed out after ${timeoutMs} ms`)));
    req.on('error', reject);
    req.end();
  });
}

export async function checkHttp(cfg: HttpConfig, timeoutMs: number, now = Date.now, egress: Egress = { allowLinkLocal: false }): Promise<CheckResult> {
  const start = performance.now();
  let url = new URL(cfg.url);
  let firstCert: number | null = null;
  try {
    let res: Resp;
    for (let hop = 0; ; hop++) {
      res = await request(url, cfg, timeoutMs, egress);
      if (firstCert === null && res.certValidTo) firstCert = res.certValidTo;
      if (res.status >= 300 && res.status < 400 && res.location && hop < MAX_REDIRECTS && !statusMatcher(cfg.expectedStatus)(res.status)) {
        url = new URL(res.location, url);
        continue;
      }
      break;
    }
    const latencyMs = Math.round(performance.now() - start);
    if (!statusMatcher(cfg.expectedStatus)(res.status)) {
      return { ok: false, latencyMs, message: `HTTP ${res.status}, expected ${cfg.expectedStatus}`, sslExpiresAt: firstCert };
    }
    if (cfg.keyword && !res.body.includes(cfg.keyword)) {
      return { ok: false, latencyMs, message: `Keyword "${cfg.keyword}" not found`, sslExpiresAt: firstCert };
    }
    if (firstCert && cfg.sslExpiryDays > 0) {
      const days = (firstCert - now()) / 86_400_000;
      if (days < cfg.sslExpiryDays) {
        return {
          ok: false,
          latencyMs,
          message: days < 0 ? 'TLS certificate expired' : `TLS certificate expires in ${Math.floor(days)} d`,
          sslExpiresAt: firstCert,
        };
      }
    }
    return { ok: true, latencyMs, message: `HTTP ${res.status}`, sslExpiresAt: firstCert };
  } catch (e) {
    return { ok: false, latencyMs: null, message: (e as Error).message || 'Request failed', sslExpiresAt: firstCert };
  }
}
