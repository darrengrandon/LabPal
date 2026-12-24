import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Route table audit. Every handler is wrapped in `api()`, which checks the admin session and
 * the same-origin rule. The only exceptions are listed here with the reason they are public;
 * a new public handler fails this test until it is added (and reviewed).
 */
const PUBLIC: Record<string, string> = {
  'POST /api/auth/login': 'signing in; rate-limited per client',
  'POST /api/auth/logout': 'clears the cookie; same-origin only',
  'GET /api/setup': 'first-run discovery; 409 once set up; rate-limited',
  'POST /api/setup': 'first-run wizard; 409 once set up; rate-limited',
  'POST /api/ingest': 'agents; bearer token, rate-limited, body-capped',
  'POST /api/pair/browser': 'zero-SSH browser/phone pairing; gated by valid single-use 6-char code, rate-limited, body-capped',
};
/** Plain handlers outside `api()`: public, read-only, no cookies needed. */
const PLAIN: Record<string, string> = {
  'GET /api/health': 'container health check',
  'GET /api/badge/[monitorId]': 'embeddable badge; public monitors only',
  'GET /status/rss.xml': 'public incident feed',
  'GET /api/status/feed': 'public incident feed, RSS or Atom; public monitors only',
  'GET /pair/[token]': 'one-time pairing script; unauthenticated curl/irm, rate-limited, requires valid single-use token',
  'GET /p/[code]': 'short one-time pairing script alias; unauthenticated curl/irm, rate-limited, requires valid single-use 6-char code',
};

const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
type Handler = { route: string; method: string; kind: 'api' | 'api-public' | 'plain' };

function routeFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? routeFiles(p) : d.name === 'route.ts' ? [p] : [];
  });
}

function handlers(): Handler[] {
  const appDir = path.resolve('src/app');
  return routeFiles(appDir).flatMap((file) => {
    const route = '/' + path.relative(appDir, path.dirname(file)).split(path.sep).join('/');
    const src = fs.readFileSync(file, 'utf8');
    // Split at each export so `{ public: true }` is attributed to its own handler.
    const parts = src.split(/(?=^export )/m);
    return parts.flatMap((part): Handler[] => {
      const m = /^export (?:const (\w+)\s*=\s*(api\()?|(?:async )?function (\w+)\s*\()/.exec(part);
      const method = m?.[1] ?? m?.[3];
      if (!method || !METHODS.includes(method)) return [];
      const kind = m?.[2] ? (/\}\s*,\s*\{\s*public:\s*true\s*\}\s*\)\s*;?\s*$/.test(part.trim()) ? 'api-public' : 'api') : 'plain';
      return [{ route, method, kind }];
    });
  });
}

describe('route table', () => {
  const all = handlers();

  it('finds the handlers (the parser is not silently matching nothing)', () => {
    expect(all.length).toBeGreaterThan(50);
    expect(all).toContainEqual({ route: '/api/monitors', method: 'POST', kind: 'api' });
  });

  it('every handler is session-guarded unless explicitly listed as public', () => {
    const unexpected = all.filter((h) => h.kind !== 'api' && !PUBLIC[`${h.method} ${h.route}`] && !PLAIN[`${h.method} ${h.route}`]);
    expect(unexpected).toEqual([]);
  });

  it('the public allowlist matches the code exactly', () => {
    const pub = all.filter((h) => h.kind === 'api-public').map((h) => `${h.method} ${h.route}`).sort();
    const plain = all.filter((h) => h.kind === 'plain').map((h) => `${h.method} ${h.route}`).sort();
    expect(pub).toEqual(Object.keys(PUBLIC).sort());
    expect(plain).toEqual(Object.keys(PLAIN).sort());
  });

  it('handlers outside api() only read', () => {
    expect(all.filter((h) => h.kind === 'plain' && h.method !== 'GET')).toEqual([]);
  });
});
