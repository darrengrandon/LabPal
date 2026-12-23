import AxeBuilder from '@axe-core/playwright';
import { test as base, expect, type Page } from '@playwright/test';

/**
 * Every test fails on console errors/warnings or uncaught page errors.
 * Chromium logs every 4xx fetch as "Failed to load resource"; a test that provokes one on
 * purpose (validation, conflict, wrong password) must name the status with `allowHttp(…)`.
 */
export const test = base.extend<{ allowHttp: (...statuses: number[]) => void; consoleIssues: string[] }>({
  allowHttp: async ({}, provide, info) => {
    const allowed = new Set<number>();
    (info as unknown as { _labpalAllowed: Set<number> })._labpalAllowed = allowed;
    await provide((...s) => s.forEach((x) => allowed.add(x)));
  },
  consoleIssues: [
    async ({ page, allowHttp }, provide, info) => {
      void allowHttp;
      const allowed = (info as unknown as { _labpalAllowed: Set<number> })._labpalAllowed;
      const issues: string[] = [];
      page.on('console', (m) => {
        if (m.type() !== 'error' && m.type() !== 'warning') return;
        const http = /^Failed to load resource: the server responded with a status of (\d{3})/.exec(m.text());
        if (http && allowed.has(Number(http[1]))) return;
        issues.push(`${m.type()}: ${m.text()}`);
      });
      page.on('pageerror', (e) => issues.push(`pageerror: ${e.message}`));
      await provide(issues);
      expect(issues, 'console errors/warnings').toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

/** WCAG 2.1 A/AA audit; returns nothing, fails with readable violations. */
export async function expectAccessible(page: Page, label = '') {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const summary = r.violations.map((v) => `${v.id} (${v.impact}): ${v.help}\n   ${v.nodes.slice(0, 4).map((n) => n.target.join(' ')).join('\n   ')}`);
  expect(summary, `axe violations ${label}`).toEqual([]);
}

/**
 * No horizontal page overflow. Mobile Chromium widens the layout viewport to fit overflowing
 * content (innerWidth grows too), so compare against the device viewport as well.
 */
export async function expectNoOverflow(page: Page) {
  const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  const device = page.viewportSize()!.width;
  expect(o.iw, 'layout viewport stays at device width').toBe(device);
  expect(o.sw, 'document scrollWidth <= innerWidth').toBeLessThanOrEqual(o.iw);
}

export const isMobile = (name: string) => name === 'mobile';

export function uid(prefix: string) {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}
