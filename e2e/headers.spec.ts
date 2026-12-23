import { expect, test } from './fixtures';

test.describe('security headers', () => {
  test('pages: a fresh nonce CSP per request, on every script; no violations while the app runs', async ({ page, request }) => {
    const violations: string[] = [];
    await page.exposeFunction('__cspViolation', (v: string) => violations.push(v));
    await page.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (e) => (window as unknown as { __cspViolation: (v: string) => void }).__cspViolation(`${e.violatedDirective} ${e.blockedURI}`));
    });
    const res = await page.goto('/');
    const csp = res!.headers()['content-security-policy'] ?? '';
    const nonce = /'nonce-([^']+)'/.exec(csp)?.[1];
    expect(nonce, csp).toBeTruthy();
    expect(csp).toContain("'strict-dynamic'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    const h = res!.headers();
    expect(h['x-frame-options']).toBe('DENY');
    expect(h['x-content-type-options']).toBe('nosniff');
    expect(h['referrer-policy']).toBe('same-origin');
    expect(h['permissions-policy']).toContain('camera=()');
    expect(h['x-powered-by']).toBeUndefined();
    // Every script in the served HTML carries that response's nonce (chunks loaded later are
    // trusted through 'strict-dynamic'); inline scripts in the live DOM all have one too.
    const doc = await request.get('/');
    const docNonce = /'nonce-([^']+)'/.exec(doc.headers()['content-security-policy'] ?? '')?.[1];
    const tags = (await doc.text()).match(/<script\b[^>]*>/g) ?? [];
    expect(tags.length).toBeGreaterThan(0);
    for (const t of tags) expect(t).toContain(`nonce="${docNonce}"`);
    const inline = await page.evaluate(() => [...document.scripts].filter((s) => !s.src && !s.nonce).map((s) => s.textContent?.slice(0, 40)));
    expect(inline).toEqual([]);
    // Navigate the app (3D canvas, files, settings) with the policy on.
    for (const p of ['/monitors', '/files', '/logs', '/settings', '/docker', '/status', '/login']) await page.goto(p);
    expect(violations).toEqual([]);
    expect(docNonce).not.toBe(nonce);
  });

  test('a missing page still gets the policy', async ({ page, allowHttp }) => {
    allowHttp(404);
    const res = await page.goto('/no-such-page');
    expect(res!.status()).toBe(404);
    expect(res!.headers()['content-security-policy']).toMatch(/'nonce-/);
  });

  test('APIs are data, never documents; the file route may only be framed by LabPal', async ({ request }) => {
    const api = await request.get('/api/health');
    expect(api.headers()['content-security-policy']).toBe("default-src 'none'; frame-ancestors 'none'");
    expect(api.headers()['x-frame-options']).toBe('DENY');
    const raw = await request.get('/api/files/raw?path=Scripts%2Fhealthcheck.ts');
    expect(raw.status()).toBe(200);
    expect(raw.headers()['x-frame-options']).toBe('SAMEORIGIN');
    expect(raw.headers()['x-content-type-options']).toBe('nosniff');
  });
});
