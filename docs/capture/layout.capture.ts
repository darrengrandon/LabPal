import { expect, test, type Browser, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

/**
 * Layout review (`pnpm screenshots docs/capture/layout.capture.ts`): every main page at laptop,
 * wide and phone sizes, into `/tmp/labpal-review/layout/`, to check that pages use the width
 * they are given. Review only, never written to docs/.
 */
const OUT = '/tmp/labpal-review/layout';

type Size = { name: string; width: number; height: number; mobile?: boolean };
const SIZES: Size[] = [
  { name: '1280', width: 1280, height: 800 },
  { name: '1440', width: 1440, height: 900 },
  { name: '1920', width: 1920, height: 1080 },
  { name: '390', width: 390, height: 844, mobile: true },
];

async function stageReady(page: Page) {
  await expect(page.getByTestId('stage').locator('canvas')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(3500);
}

async function settledList(page: Page) {
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  await page.waitForTimeout(800);
}

const PAGES: { name: string; mode?: '2d'; go: (p: Page) => Promise<void> }[] = [
  { name: 'rack-3d', go: async (p) => { await p.goto('/'); await stageReady(p); } },
  { name: 'rack-2d', mode: '2d', go: async (p) => { await p.goto('/'); await expect(p.getByRole('heading', { name: 'Devices' })).toBeVisible(); await p.waitForTimeout(800); } },
  {
    name: 'drawer-pi',
    go: async (p) => {
      await p.goto('/?device=pi-witness');
      await expect(p.getByRole('complementary', { name: 'pi-witness details' })).toBeVisible();
      await p.waitForTimeout(3500);
    },
  },
  { name: 'inspector-pi', go: async (p) => { await p.goto('/?device=pi-witness&inspect=1'); await stageReady(p); } },
  { name: 'inspector-forge', go: async (p) => { await p.goto('/?device=forge&inspect=1'); await stageReady(p); } },
  { name: 'monitors', go: async (p) => { await p.goto('/monitors'); await settledList(p); } },
  { name: 'docker', go: async (p) => { await p.goto('/docker'); await settledList(p); } },
  { name: 'files', go: async (p) => { await p.goto('/files'); await settledList(p); } },
  { name: 'logs', go: async (p) => { await p.goto('/logs'); await settledList(p); } },
  { name: 'topology', go: async (p) => { await p.goto('/topology'); await settledList(p); } },
  { name: 'settings', go: async (p) => { await p.goto('/settings'); await settledList(p); } },
];

async function capture(browser: Browser, s: Size, pg: (typeof PAGES)[number]) {
  const ctx = await browser.newContext({ viewport: { width: s.width, height: s.height }, deviceScaleFactor: 1, isMobile: !!s.mobile, hasTouch: !!s.mobile, colorScheme: 'dark', timezoneId: 'UTC', reducedMotion: 'reduce' });
  await ctx.addInitScript((m) => {
    localStorage.setItem('labpal-theme', 'dark');
    if (m) localStorage.setItem('labpal-rack-mode', m);
  }, pg.mode ?? null);
  const page = await ctx.newPage();
  await pg.go(page);
  await page.screenshot({ path: path.join(OUT, `${pg.name}-${s.name}.png`), animations: 'disabled', caret: 'hide', fullPage: pg.name === 'settings' });
  await ctx.close();
}

test('layout review', async ({ browser }) => {
  test.setTimeout(900_000);
  mkdirSync(OUT, { recursive: true });
  for (const s of SIZES) for (const pg of PAGES) await capture(browser, s, pg);
});
