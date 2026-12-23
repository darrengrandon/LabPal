import { describe, expect, it } from 'vitest';
import { sameOrigin } from '@/server/auth/origin';

const req = (method: string, headers: Record<string, string>) => new Request('http://lab.local:3000/api/x', { method, headers: { host: 'lab.local:3000', ...headers } });

describe('sameOrigin (CSRF defence on top of SameSite=Lax)', () => {
  it('lets reads through: GET/HEAD never change state', () => {
    expect(sameOrigin(req('GET', { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }))).toBe(true);
    expect(sameOrigin(req('HEAD', { 'sec-fetch-site': 'cross-site' }))).toBe(true);
  });

  it('accepts same-origin browser requests and non-browser clients', () => {
    expect(sameOrigin(req('POST', { origin: 'http://lab.local:3000', 'sec-fetch-site': 'same-origin' }))).toBe(true);
    expect(sameOrigin(req('POST', {}))).toBe(true); // curl, agents: no Origin, no Sec-Fetch-*
    expect(sameOrigin(req('POST', { 'sec-fetch-site': 'none' }))).toBe(true); // typed / bookmarked
  });

  it('refuses cross-site and same-site (sibling subdomain) writes by Sec-Fetch-Site, even without Origin', () => {
    for (const site of ['cross-site', 'same-site']) {
      expect(sameOrigin(req('POST', { 'sec-fetch-site': site })), site).toBe(false);
      expect(sameOrigin(req('DELETE', { 'sec-fetch-site': site, origin: 'http://lab.local:3000' })), site).toBe(false);
    }
  });

  it('refuses a foreign or malformed Origin', () => {
    expect(sameOrigin(req('POST', { origin: 'https://evil.example' }))).toBe(false);
    expect(sameOrigin(req('PATCH', { origin: 'http://lab.local:3001' }))).toBe(false);
    expect(sameOrigin(req('PUT', { origin: 'null' }))).toBe(false); // sandboxed iframes, file://
    expect(sameOrigin(req('POST', { origin: 'not a url' }))).toBe(false);
  });

  it('a proxy that rewrites Host is honoured through X-Forwarded-Host', () => {
    expect(sameOrigin(req('POST', { host: '127.0.0.1:3000', 'x-forwarded-host': 'lab.example.org', origin: 'https://lab.example.org' }))).toBe(true);
  });
});
