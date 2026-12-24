import { expect, test, type Browser, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

/**
 * Full visual critique (`pnpm screenshots docs/capture/final.capture.ts`): every main route at
 * 1280x800, 1920x1080 and 390x844 in dark and light, into `/tmp/labpal-review/final-sprint/`,
 * named `<route>-<size>-<theme>.png`. Review only, never written to docs/. `ONLY=<route>[,…]`,
 * `SIZES=1280,390` and `THEMES=light` narrow a run while iterating.
 */
const OUT = '/tmp/labpal-review/final-sprint';

type Size = { name: string; width: number; height: number; mobile?: boolean };
const SIZES: Size[] = [
  { name: '1280', width: 1280, height: 800 },
  { name: '1920', width: 1920, height: 1080 },
  { name: '390', width: 390, height: 844, mobile: true },
];
const THEMES = ['dark', 'light'] as const;

async function stageReady(page: Page) {
  await expect(page.getByTestId('stage').locator('canvas')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(3500);
}

async function settled(page: Page) {
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  await page.waitForTimeout(800);
}

/** Open the inspector on a host; on phones the parts sheet stays closed so the model shows. */
async function inspect(page: Page, host: string) {
  await page.goto(`/?device=${host}&inspect=1`);
  await stageReady(page);
}

async function view(page: Page, name: 'Exploded' | 'Thermal' | 'X-Ray') {
  await page.getByRole('button', { name, exact: true }).click();
  await page.waitForTimeout(2000);
}

const ROUTES: { name: string; mode?: '2d'; full?: boolean; go: (p: Page) => Promise<void> }[] = [
  { name: 'rack-3d', go: async (p) => { await p.goto('/'); await stageReady(p); } },
  { name: 'rack-2d', mode: '2d', go: async (p) => { await p.goto('/'); await expect(p.getByRole('heading', { name: 'Devices' })).toBeVisible(); await p.waitForTimeout(800); } },
  { name: 'pi-normal', go: (p) => inspect(p, 'pi-witness') },
  { name: 'pi-exploded', go: async (p) => { await inspect(p, 'pi-witness'); await view(p, 'Exploded'); } },
  { name: 'pi-thermal', go: async (p) => { await inspect(p, 'pi-witness'); await view(p, 'Thermal'); } },
  { name: 'forge-xray', go: (p) => inspect(p, 'forge') },
  { name: 'tiny-dock', go: (p) => inspect(p, 'tiny-01') },
  { name: 'topology', go: async (p) => { await p.goto('/topology'); await settled(p); } },
  { name: 'monitors', go: async (p) => { await p.goto('/monitors'); await settled(p); } },
  { name: 'files', go: async (p) => { await p.goto('/files'); await settled(p); } },
  { name: 'docker', go: async (p) => { await p.goto('/docker'); await settled(p); } },
  { name: 'logs', go: async (p) => { await p.goto('/logs'); await settled(p); } },
  { name: 'settings', full: true, go: async (p) => { await p.goto('/settings'); await settled(p); } },
];

async function capture(browser: Browser, s: Size, theme: (typeof THEMES)[number], r: (typeof ROUTES)[number]) {
  const ctx = await browser.newContext({ viewport: { width: s.width, height: s.height }, deviceScaleFactor: 1, isMobile: !!s.mobile, hasTouch: !!s.mobile, colorScheme: theme, timezoneId: 'UTC', reducedMotion: 'reduce' });
  await ctx.addInitScript(
    ([t, m]) => {
      localStorage.setItem('labpal-theme', t!);
      if (m) localStorage.setItem('labpal-rack-mode', m);
    },
    [theme, r.mode ?? null] as const,
  );
  const page = await ctx.newPage();
  await r.go(page);
  await page.screenshot({ path: path.join(OUT, `${r.name}-${s.name}-${theme}.png`), animations: 'disabled', caret: 'hide', fullPage: !!r.full });
  await ctx.close();
}

test('final visual critique', async ({ browser }) => {
  test.setTimeout(3_600_000);
  mkdirSync(OUT, { recursive: true });
  const only = process.env.ONLY?.split(',');
  const sizes = process.env.SIZES?.split(',');
  const themes = process.env.THEMES?.split(',');
  for (const theme of THEMES.filter((t) => !themes || themes.includes(t)))
    for (const s of SIZES.filter((x) => !sizes || sizes.includes(x.name)))
      for (const r of ROUTES.filter((x) => !only || only.includes(x.name))) await capture(browser, s, theme, r);
});
