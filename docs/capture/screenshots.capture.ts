import { expect, test, type Browser, type Page } from '@playwright/test';
import { copyFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const REVIEW = '/tmp/labpal-review';
const FINAL = path.resolve(__dirname, '../screenshots');
const save = process.env.SAVE === '1';

type Shot = { name: string; width: number; height: number; theme: 'dark' | 'light'; mobile?: boolean; final?: string; go: (p: Page) => Promise<void> };

/** The 3D canvas has drawn a scene, and the camera has eased in. */
async function settled(page: Page) {
  const canvas = page.getByTestId('stage').locator('canvas');
  await expect(canvas).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(3500);
}

const rack = async (page: Page) => {
  await page.goto('/');
  await settled(page);
};
const pi = async (page: Page) => {
  await page.goto('/?device=pi-witness&inspect=1');
  const parts = page.getByRole('complementary', { name: 'pi-witness parts' });
  await settled(page);
  await parts.getByRole('button', { name: /BCM2712 SoC/ }).click();
  await expect(parts.getByRole('heading', { name: 'BCM2712 SoC' })).toBeVisible();
  // Selecting a part zooms onto it; step back so the whole board frames the highlighted SoC.
  await page.waitForTimeout(2500);
  const box = (await page.getByTestId('stage').locator('canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < 14; i++) {
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(60);
  }
  await page.mouse.move(0, 0);
  await page.waitForTimeout(1500);
};
/** Select a part in the inspector's parts list; the camera zooms onto it, then steps back `out` notches. */
async function pick(page: Page, host: string, part: RegExp, out: number) {
  await page.goto(`/?device=${host}&inspect=1`);
  const parts = page.getByRole('complementary', { name: `${host} parts` });
  await settled(page);
  await parts.getByRole('button', { name: part }).click();
  await page.waitForTimeout(2500);
  const box = (await page.getByTestId('stage').locator('canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < out; i++) {
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(60);
  }
  await page.mouse.move(0, 0);
  await page.waitForTimeout(1500);
}
const gpu = (page: Page) => pick(page, 'forge', /RTX 4070 SUPER Founders Edition/, 2);
const dock = (page: Page) => pick(page, 'tiny-01', /Coral USB Accelerator/, 12);
const monitors = async (page: Page) => {
  await page.goto('/monitors');
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  await page.waitForTimeout(800);
};

const SHOTS: Shot[] = [
  { name: 'desktop', width: 1280, height: 800, theme: 'dark', final: 'desktop.png', go: rack },
  { name: 'raspberry-pi-5', width: 1280, height: 800, theme: 'dark', final: 'raspberry-pi-5.png', go: pi },
  { name: 'mobile', width: 390, height: 844, theme: 'light', mobile: true, final: 'mobile.png', go: monitors },
  { name: 'rtx-4070-super-xray', width: 1280, height: 800, theme: 'dark', final: 'rtx-4070-super-xray.png', go: gpu },
  { name: 'peripherals', width: 1280, height: 800, theme: 'light', final: 'peripherals.png', go: dock },
  { name: 'desktop-wide', width: 1920, height: 1080, theme: 'dark', final: 'desktop-wide.png', go: rack },
  // Review only: large screens and the other theme.
  { name: 'raspberry-pi-5-1920', width: 1920, height: 1080, theme: 'dark', go: pi },
  { name: 'desktop-light', width: 1280, height: 800, theme: 'light', go: rack },
  { name: 'raspberry-pi-5-light', width: 1280, height: 800, theme: 'light', go: pi },
  { name: 'mobile-dark', width: 390, height: 844, theme: 'dark', mobile: true, go: monitors },
  { name: 'mobile-rack', width: 390, height: 844, theme: 'light', mobile: true, go: rack },
];

async function capture(browser: Browser, s: Shot) {
  // Device pixel ratio 1: the files keep the README's sizes exactly.
  const ctx = await browser.newContext({ viewport: { width: s.width, height: s.height }, deviceScaleFactor: 1, isMobile: !!s.mobile, hasTouch: !!s.mobile, colorScheme: s.theme, timezoneId: 'UTC', reducedMotion: 'reduce' });
  await ctx.addInitScript((t) => localStorage.setItem('labpal-theme', t), s.theme);
  const page = await ctx.newPage();
  await s.go(page);
  const file = path.join(REVIEW, `${s.name}.png`);
  await page.screenshot({ path: file, animations: 'disabled', caret: 'hide' });
  await ctx.close();
  if (save && s.final) copyFileSync(file, path.join(FINAL, s.final));
}

test('README screenshots', async ({ browser }) => {
  mkdirSync(REVIEW, { recursive: true });
  for (const s of SHOTS) await capture(browser, s);
});
