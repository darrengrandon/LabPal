import { describe, expect, it } from 'vitest';
import { API_CSP, pageCsp, SECURITY_HEADERS } from '@/lib/csp';

describe('CSP', () => {
  it('pages: nonce + strict-dynamic, no inline script, no eval outside dev, no framing, no plugins', () => {
    const csp = pageCsp('abc');
    expect(csp).toContain("script-src 'self' 'nonce-abc' 'strict-dynamic'");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).not.toContain('upgrade-insecure-requests'); // LAN http installs
    expect(pageCsp('abc', true)).toContain("'unsafe-eval'");
  });
  it('APIs: nothing loads', () => expect(API_CSP).toBe("default-src 'none'; frame-ancestors 'none'"));
  it('the baseline set denies framing and sniffing', () => {
    const m = Object.fromEntries(SECURITY_HEADERS.map((h) => [h.key, h.value]));
    expect(m['X-Frame-Options']).toBe('DENY');
    expect(m['X-Content-Type-Options']).toBe('nosniff');
  });
});
