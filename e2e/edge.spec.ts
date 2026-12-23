import type { Page } from '@playwright/test';
import { expect, expectAccessible, expectNoOverflow, test } from './fixtures';

/** Waits until the renderer exists (R3F sizes the canvas once it has one; 300×150 is the default). */
const rendered = (page: Page) =>
  page.waitForFunction(() => {
    const c = document.querySelector<HTMLCanvasElement>('[data-testid="stage"] canvas');
    return !!c && (c.width !== 300 || c.height !== 150);
  });

const loseContext = (page: Page) =>
  page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('[data-testid="stage"] canvas');
    const gl = c?.getContext('webgl2') ?? c?.getContext('webgl');
    const ext = gl?.getExtension('WEBGL_lose_context');
    if (!ext) return false;
    ext.loseContext();
    return true;
  });

test('rapid 3D/2D toggling: ends in the last mode chosen, one canvas at most, no errors', async ({ page }) => {
  await page.goto('/');
  const stage = page.getByTestId('stage');
  const b3 = page.getByRole('button', { name: '3D', exact: true });
  const b2 = page.getByRole('button', { name: '2D', exact: true });
  for (let i = 0; i < 12; i++) {
    await b2.click();
    await b3.click();
  }
  await b2.click();
  await expect(stage).toHaveAttribute('data-mode', '2d');
  await expect(stage.locator('canvas')).toHaveCount(0);
  await b3.click();
  await expect(stage).toHaveAttribute('data-mode', '3d');
  await expect(stage.locator('canvas')).toHaveCount(1);
  await expect(page.getByText(/3D needs WebGL/)).toHaveCount(0);
});

test('WebGL context loss in the rack view falls back to the flat view with a notice', async ({ page }) => {
  await page.goto('/');
  const stage = page.getByTestId('stage');
  await rendered(page);
  expect(await loseContext(page)).toBe(true);
  await expect(page.getByText('3D needs WebGL, which this browser did not provide. Showing the flat view.')).toBeVisible();
  await expect(stage.getByRole('button', { name: /vault/ })).toBeVisible();
  await expect(page.getByRole('button', { name: '3D', exact: true })).toBeDisabled();
  await expectAccessible(page, 'after context loss');
});

test('WebGL context loss in the inspector keeps the parts reachable', async ({ page }) => {
  await page.goto('/?device=vault&inspect=1');
  await expect(page.getByRole('img', { name: /3D model of vault/ })).toBeVisible();
  await rendered(page);
  expect(await loseContext(page)).toBe(true);
  await expect(page.getByText(/3D needs WebGL/)).toBeVisible();
  await expect(page.getByRole('img', { name: /3D model of vault/ })).toHaveCount(0);
  // The 2D parts grid takes over: every part still selectable.
  const grid = page.getByTestId('stage').getByRole('button').first();
  await expect(grid).toBeVisible();
});

test('desktop ↔ mobile resizes keep every page usable', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'drives the viewport itself');
  for (const p of ['/', '/?device=vault&inspect=1', '/monitors', '/files', '/logs', '/settings', '/status']) {
    await page.goto(p);
    for (const size of [{ width: 390, height: 844 }, { width: 1280, height: 800 }, { width: 844, height: 390 }, { width: 1280, height: 800 }]) {
      await page.setViewportSize(size);
      await page.waitForTimeout(150);
      await expectNoOverflow(page);
    }
  }
  await page.goto('/');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('stage')).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByTestId('stage').locator('canvas')).toHaveCount(1);
});
