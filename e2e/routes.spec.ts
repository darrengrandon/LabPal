import { expect, expectAccessible, expectNoOverflow, test } from './fixtures';

// Every route and every tab: renders, passes axe (WCAG 2.1 AA), no horizontal overflow.
const ROUTES: { path: string; heading: RegExp; tab?: RegExp }[] = [
  { path: '/', heading: /^Rack$/ },
  { path: '/monitors', heading: /^Monitors$/ },
  { path: '/monitors?tab=maintenance', heading: /^Monitors$/, tab: /Maintenance/ },
  { path: '/monitors?tab=alerts', heading: /^Monitors$/, tab: /Alerts/ },
  { path: '/monitors/1', heading: /.+/ },
  { path: '/topology', heading: /^Network$/ },
  { path: '/files', heading: /^Files$/ },
  { path: '/docker', heading: /^Docker$/ },
  { path: '/logs', heading: /^Logs$/ },
  { path: '/settings', heading: /^Settings$/ },
  { path: '/status', heading: /status/i },
];

for (const r of ROUTES) {
  test(`route ${r.path} renders, is accessible and does not overflow`, async ({ page }) => {
    await page.goto(r.path);
    await expect(page.getByRole('heading', { level: 1, name: r.heading })).toBeVisible();
    if (r.tab) await expect(page.getByRole('tab', { name: r.tab })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    await expectNoOverflow(page);
    await expectAccessible(page, r.path);
  });
}

test('logs incidents tab is accessible and does not overflow', async ({ page }) => {
  await page.goto('/logs');
  await page.getByRole('tab', { name: 'Incidents' }).click();
  await expect(page.getByRole('table')).toBeVisible();
  await expectNoOverflow(page);
  await expectAccessible(page, 'logs incidents');
});

test('rack 2D mode is accessible and does not overflow', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '2D', exact: true }).click();
  await expect(page.getByTestId('stage')).toHaveAttribute('data-mode', '2d');
  await expectNoOverflow(page);
  await expectAccessible(page, 'rack 2d');
  await page.getByRole('button', { name: '3D', exact: true }).click();
});

test('unknown route shows a not-found page with a way back', async ({ page, allowHttp }) => {
  allowHttp(404);
  const res = await page.goto('/no-such-page');
  expect(res?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: /rack|home|back/i }).first()).toBeVisible();
  await expectAccessible(page, '404');
});

test('both themes pass axe on the main views', async ({ page }) => {
  for (const theme of ['dark', 'light'] as const) {
    await page.goto('/monitors');
    await page.evaluate((t) => {
      localStorage.setItem('labpal-theme', t);
    }, theme);
    for (const path of ['/', '/monitors', '/files', '/status']) {
      await page.goto(path);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
      await expectAccessible(page, `${theme} ${path}`);
    }
  }
});

test('no dead links: every internal link resolves', async ({ page, request }) => {
  const seen = new Set<string>();
  for (const path of ['/', '/topology', '/monitors', '/monitors/1', '/files', '/docker', '/logs', '/settings', '/status']) {
    await page.goto(path);
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    const hrefs = await page.locator('a[href]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).getAttribute('href') ?? ''));
    for (const h of hrefs) {
      expect(h, 'no placeholder links').not.toMatch(/^(#|javascript:)?$/);
      if (!h.startsWith('/') || seen.has(h)) continue;
      seen.add(h);
      const res = await request.get(h);
      expect(res.status(), `link ${h} on ${path}`).toBeLessThan(400);
    }
  }
  expect(seen.size).toBeGreaterThan(5);
});

test('navigation reaches every section', async ({ page }, info) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Main' }).filter({ visible: true });
  for (const [label, heading] of [['Monitors', 'Monitors'], ['Files', 'Files'], ['Docker', 'Docker'], ['Logs', 'Logs'], ['Rack', 'Rack']]) {
    await nav.getByRole('link', { name: label }).click();
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    await expect(nav.getByRole('link', { name: label })).toHaveAttribute('aria-current', 'page');
  }
  if (info.project.name === 'mobile') await page.getByRole('link', { name: 'Settings' }).click();
  else await page.getByRole('complementary', { name: 'Primary' }).getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
});

test('theme toggle switches and persists', async ({ page }) => {
  await page.goto('/');
  const before = await page.locator('html').getAttribute('data-theme');
  await page.getByRole('button', { name: /Switch to (light|dark) theme/ }).filter({ visible: true }).first().click();
  const after = await page.locator('html').getAttribute('data-theme');
  expect(after).not.toBe(before);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', after!);
});
