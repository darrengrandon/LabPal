import type { Page } from '@playwright/test';
import { expect, expectAccessible, test } from './fixtures';

async function distinctColors(page: Page, png: Buffer) {
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = 96;
    c.height = 96;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, 96, 96);
    const d = ctx.getImageData(0, 0, 96, 96).data;
    const colors = new Set<number>();
    for (let i = 0; i < d.length; i += 4) colors.add((d[i]! >> 4) * 256 + (d[i + 1]! >> 4) * 16 + (d[i + 2]! >> 4));
    return colors.size;
  }, png.toString('base64'));
}

test('3D scene renders non-blank pixels and a device opens the drawer', async ({ page }) => {
  await page.goto('/');
  const stage = page.getByTestId('stage');
  await expect(stage).toHaveAttribute('data-mode', '3d');
  const canvas = stage.locator('canvas');
  await expect(canvas).toBeVisible();
  // The WebGL canvas drew a scene, not a flat clear colour: count distinct colours in a screenshot.
  await expect
    .poll(async () => distinctColors(page, await canvas.screenshot()), { timeout: 20_000 })
    .toBeGreaterThan(8);

  // Device list is the accessible equivalent of clicking a mesh.
  const atlas = page.getByRole('button', { name: /atlas/ }).first();
  await atlas.click();
  const drawer = page.getByRole('dialog', { name: /atlas/ }).or(page.getByRole('complementary', { name: /atlas/ }));
  await expect(drawer).toBeVisible();
  await expect(drawer.getByText('CPU', { exact: true })).toBeVisible();
  // Audit the settled drawer: mid-transition opacity blends colours and skews contrast.
  await expect.poll(() => drawer.evaluate((e) => e.getAnimations().length)).toBe(0);
  await expectAccessible(page, 'drawer metrics');

  for (const tab of ['Monitors', 'Files', 'Metrics']) {
    await drawer.getByRole('tab', { name: tab }).click();
    await expect(drawer.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
  }
  await drawer.getByRole('button', { name: 'Close details' }).click();
  await expect(drawer).toBeHidden();

  await page.getByRole('button', { name: 'Fit view' }).click();
  await expect(canvas).toBeVisible();
});

test('clicking a device in the 3D canvas focuses it', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'pixel picking on the large desktop canvas');
  await page.goto('/');
  const canvas = page.getByTestId('stage').locator('canvas');
  await expect(canvas).toBeVisible();
  await page.waitForTimeout(1500);
  // Sweep the canvas centre area until a device is hit.
  const box = (await canvas.boundingBox())!;
  let opened = false;
  for (let y = 0.3; y <= 0.75 && !opened; y += 0.05) {
    for (let x = 0.15; x <= 0.85 && !opened; x += 0.05) {
      await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
      opened = await page.getByRole('tab', { name: 'Metrics' }).isVisible();
    }
  }
  expect(opened, 'a click on the canvas selected a device').toBe(true);
});

test('2D mode shows a card per device and the choice persists', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '2D', exact: true }).click();
  const stage = page.getByTestId('stage');
  await expect(stage).toHaveAttribute('data-mode', '2d');
  await expect(stage.getByRole('button', { name: /vault/ })).toBeVisible();
  // Leaving 3D disposes the WebGL context; that must not read as "no WebGL".
  await page.waitForTimeout(500);
  await expect(page.getByText(/3D needs WebGL/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: '3D', exact: true })).toBeEnabled();
  await page.reload();
  await expect(page.getByTestId('stage')).toHaveAttribute('data-mode', '2d');
  await page.getByTestId('stage').getByRole('button', { name: /vault/ }).click();
  await expect(page.getByRole('tab', { name: 'Metrics' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tab', { name: 'Metrics' })).toBeHidden();
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('stage')).toHaveAttribute('data-mode', '3d');
});
