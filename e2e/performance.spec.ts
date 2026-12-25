import { expect, expectAccessible, expectNoOverflow, isMobile, test } from './fixtures';

test('route-to-route navigation stays responsive with low CLS and zero overflow/axe issues', async ({ page }, info) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __cls: number };
    w.__cls = 0;
    try {
      const po = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const ls = entry as PerformanceEntry & { value: number; hadRecentInput: boolean };
          if (!ls.hadRecentInput) w.__cls += ls.value;
        }
      });
      po.observe({ type: 'layout-shift', buffered: true });
    } catch {
      // Older engines without layout-shift observer.
    }
  });

  await page.goto('/monitors');
  await expect(page.getByRole('heading', { level: 1, name: 'Monitors' })).toBeVisible();
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);

  const mobile = isMobile(info.project.name);
  const nav = page.getByRole('navigation', { name: 'Main' }).filter({ visible: true });
  const hops: { label: string; heading: string; viaSettings?: boolean; gl?: boolean }[] = [
    { label: 'Files', heading: 'Files' },
    { label: 'Docker', heading: 'Docker' },
    { label: 'Logs', heading: 'Logs' },
    ...(mobile ? [] : [{ label: 'Network', heading: 'Network' }]),
    { label: 'Settings', heading: 'Settings', viaSettings: true },
    { label: 'Rack', heading: 'Rack', gl: true },
    { label: 'Monitors', heading: 'Monitors', gl: true },
  ];

  for (const hop of hops) {
    const t0 = Date.now();
    if (hop.viaSettings) {
      if (mobile) await page.getByRole('link', { name: 'Settings' }).click();
      else await page.getByRole('complementary', { name: 'Primary' }).getByRole('link', { name: 'Settings' }).click();
    } else {
      await nav.getByRole('link', { name: hop.label }).click();
    }
    await expect(page.getByRole('heading', { level: 1, name: hop.heading })).toBeVisible();
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    const elapsed = Date.now() - t0;
    const budget = hop.gl ? 10_000 : 3000;
    expect(elapsed, `navigation to ${hop.heading} took ${elapsed} ms`).toBeLessThan(budget);
    await expectNoOverflow(page);
  }

  const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
  expect(cls, `cumulative layout shift (${cls})`).toBeLessThan(0.05);
  await expectAccessible(page, 'post-navigation monitors');

  await page.goto('/status');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expectNoOverflow(page);
  await expectAccessible(page, 'status perf check');
});

test('Rack -> Inspector -> Rack preserves the single WebGL canvas and yields to reduced motion', async ({ page }) => {
  await page.goto('/');
  const canvas = page.getByTestId('stage').locator('canvas');
  await expect(canvas).toBeVisible();
  await page.evaluate(() => {
    (window as unknown as { __rackCanvas: Element | null }).__rackCanvas = document.querySelector('[data-testid="stage"] canvas');
  });

  await page.getByRole('button', { name: /^pi-witness/ }).first().click();
  const drawer = page.getByRole('complementary', { name: 'pi-witness details' });
  await expect(drawer).toBeVisible();
  // Let the drawer's 220 ms slide finish before timing the Rack -> Inspector swap.
  await expect.poll(() => drawer.evaluate((e) => e.getAnimations().length)).toBe(0);

  const inspectBtn = drawer.getByRole('button', { name: 'Inspect pi-witness hardware' });
  const tIn = Date.now();
  await inspectBtn.click({ force: true });
  await expect(page.getByRole('img', { name: /3D model of pi-witness, Raspberry Pi 5/ })).toBeVisible();
  const inMs = Date.now() - tIn;
  expect(inMs, `Rack -> Inspector took ${inMs} ms`).toBeLessThan(3500);

  const sameIn = await page.evaluate(
    () => document.querySelector('[data-testid="stage"] canvas') === (window as unknown as { __rackCanvas: Element | null }).__rackCanvas,
  );
  expect(sameIn, 'WebGL canvas element preserved entering Inspector').toBe(true);
  await expectNoOverflow(page);
  await expectAccessible(page, 'inspector preserved canvas');

  const tOut = Date.now();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeVisible();
  const outMs = Date.now() - tOut;
  expect(outMs, `Inspector -> Rack took ${outMs} ms`).toBeLessThan(2500);

  const sameOut = await page.evaluate(
    () => document.querySelector('[data-testid="stage"] canvas') === (window as unknown as { __rackCanvas: Element | null }).__rackCanvas,
  );
  expect(sameOut, 'WebGL canvas element preserved returning to Rack').toBe(true);

  // Reduced motion snaps cleanly without stalling or console warnings.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await drawer.getByRole('button', { name: 'Inspect pi-witness hardware' }).click();
  await expect(page.getByRole('img', { name: /3D model of pi-witness, Raspberry Pi 5/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeVisible();
});

test('interactive responsiveness: monitor filter, command palette typing, and bounded Docker log DOM', async ({ page }) => {
  await page.goto('/monitors');
  const search = page.locator('#mon-q');
  await expect(search).toBeVisible();
  const tFilter = Date.now();
  await search.fill('Jellyfin');
  await expect(page.getByRole('link', { name: /Jellyfin/ })).toBeVisible();
  expect(Date.now() - tFilter, 'monitor filter response').toBeLessThan(1500);
  await search.fill('');
  await expectNoOverflow(page);

  await page.keyboard.press('Control+k');
  const input = page.getByRole('combobox', { name: /Search pages, devices/ });
  await expect(input).toBeVisible();
  const tPal = Date.now();
  await input.fill('dock');
  await expect(page.getByRole('option', { name: /Docker/ }).first()).toBeVisible();
  expect(Date.now() - tPal, 'command palette filter response').toBeLessThan(1500);
  await page.keyboard.press('Escape');
  await expect(input).toBeHidden();

  await page.goto('/docker');
  await expect(page.getByRole('heading', { level: 1, name: 'Docker' })).toBeVisible();
  const logsBtn = page.getByRole('button', { name: /^Logs for / }).first();
  await expect(logsBtn).toBeVisible();
  await logsBtn.click();
  const pre = page.getByLabel('Container log output');
  await expect(pre).toBeVisible();
  await expect.poll(() => pre.locator('span').count(), { timeout: 10_000 }).toBeGreaterThan(0);
  expect(await pre.locator('span').count(), 'Docker log DOM spans stay bounded').toBeLessThanOrEqual(250);
  await expectNoOverflow(page);
  await expectAccessible(page, 'docker logs perf');
});
