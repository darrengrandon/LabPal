import { expect, expectNoOverflow, test } from './fixtures';

// Wide screens: app pages use the width beside the sidebar instead of stopping at a fixed cap,
// with the page padding on both sides. /status stays a narrow, centred column.
const WIDE = { width: 1920, height: 1080 };
const PAGES: { path: string; heading: RegExp }[] = [
  { path: '/', heading: /^Rack$/ },
  { path: '/topology', heading: /^Network$/ },
  { path: '/monitors', heading: /^Monitors$/ },
  { path: '/files', heading: /^Files$/ },
  { path: '/docker', heading: /^Docker$/ },
  { path: '/logs', heading: /^Logs$/ },
  { path: '/settings', heading: /^Settings$/ },
];

/** Gap between the right edge of the page's widest content and the viewport. */
async function rightGap(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const el = document.querySelector('.main .page')!;
    const pad = parseFloat(getComputedStyle(el).paddingRight);
    const r = el.getBoundingClientRect();
    return { gap: window.innerWidth - (r.right - pad), pad };
  });
}

for (const p of PAGES) {
  test(`${p.path} fills a 1920 px wide screen`, async ({ page }, info) => {
    test.skip(info.project.name === 'mobile', 'wide desktop viewport');
    await page.setViewportSize(WIDE);
    await page.goto(p.path);
    await expect(page.getByRole('heading', { level: 1, name: p.heading })).toBeVisible();
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    const { gap, pad } = await rightGap(page);
    // Content ends one page padding from the edge (scrollbar allowance), not hundreds of px short.
    expect(gap).toBeLessThanOrEqual(pad + 20);
    await expectNoOverflow(page);
  });
}

test('the 3D stage widens with the screen beside the device list', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'wide desktop viewport');
  await page.setViewportSize(WIDE);
  await page.goto('/');
  const stage = page.getByTestId('stage');
  await expect(stage).toBeVisible();
  const devices = page.getByRole('heading', { name: 'Devices' });
  await expect(devices).toBeVisible();
  const s = (await stage.boundingBox())!;
  const d = (await page.locator('.side-col').boundingBox())!;
  expect(d.x).toBeGreaterThan(s.x + s.width);
  expect(d.x + d.width).toBeGreaterThan(WIDE.width - 60);
  expect(s.width).toBeGreaterThan(1300);
});

test('settings uses two columns of cards on a wide screen', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'wide desktop viewport');
  await page.setViewportSize(WIDE);
  await page.goto('/settings');
  const hardware = page.getByRole('region', { name: 'Hardware' });
  const general = page.getByRole('region', { name: 'General' });
  await expect(general).toBeVisible();
  const h = (await hardware.boundingBox())!;
  const g = (await general.boundingBox())!;
  expect(g.x).toBeGreaterThan(h.x + h.width);
  expect(Math.abs(g.y - h.y)).toBeLessThan(4);
});

test('the public status page stays a narrow centred column', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'wide desktop viewport');
  await page.setViewportSize(WIDE);
  await page.goto('/status');
  const box = (await page.locator('.status-page').boundingBox())!;
  expect(box.width).toBeLessThanOrEqual(820);
  expect(Math.abs(box.x - (WIDE.width - (box.x + box.width)))).toBeLessThan(20);
});
