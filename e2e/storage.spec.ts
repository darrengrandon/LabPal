import type { Page } from '@playwright/test';
import { expect, expectAccessible, expectNoOverflow, test } from './fixtures';

async function inspect(page: Page, host: string) {
  await page.goto(`/?device=${host}&inspect=1`);
  await expect(page.getByRole('img', { name: new RegExp(`3D model of ${host}`) })).toBeVisible();
  const parts = page.getByRole('complementary', { name: `${host} parts` });
  if (!(await parts.isVisible())) await page.getByRole('button', { name: 'Parts list' }).click();
  await expect(parts).toBeVisible();
  await expect.poll(() => parts.evaluate((e) => e.getAnimations().length)).toBe(0);
  return parts;
}

test('NAS drive: identity, masked serial, health, space, what fills it, Files link', async ({ page }) => {
  const parts = await inspect(page, 'vault');
  // Four reported drives fill the four bays, each its own part.
  const drives = parts.getByRole('list', { name: 'All parts' }).getByRole('button', { name: /WD Red Plus 12TB/ });
  await expect(drives).toHaveCount(4);
  await parts.getByRole('button', { name: /sata2/ }).click();

  const panel = parts.getByRole('region', { name: 'WD Red Plus 12TB (WD120EFBX)' });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('/dev/sata2');
  await expect(panel).toContainText('Western Digital');
  await expect(panel).toContainText('12 TB');

  // Serial is masked until asked for.
  await expect(panel).toContainText('•••• •••• H7KX');
  await expect(panel).not.toContainText('5QG2H7KX');
  const reveal = panel.getByRole('button', { name: 'Show serial' });
  await expect(reveal).toHaveAttribute('aria-pressed', 'false');
  await reveal.click();
  await expect(panel).toContainText('5QG2H7KX');
  await expect(panel.getByRole('button', { name: 'Hide serial' })).toHaveAttribute('aria-pressed', 'true');

  const health = panel.getByRole('region', { name: 'Drive health' });
  await expect(health).toContainText('S.M.A.R.T. passed');
  await expect(health).toContainText('Powered on');

  const space = panel.getByRole('region', { name: 'Space' });
  await expect(space.getByRole('meter', { name: /\/volume1: \d+ % used/ })).toBeVisible();
  await expect(space).toContainText('Member of md2 (RAID 5, 4 members)');
  await expect(panel.getByRole('table')).toContainText('sata2p3');

  const fills = panel.getByRole('list', { name: 'Largest folders on /volume1' });
  await expect(fills).toContainText('media');
  await expect(fills).toContainText('Backups');

  await expectNoOverflow(page);
  await expectAccessible(page);

  await panel.getByRole('link', { name: 'Open in Files' }).click();
  await expect(page).toHaveURL(/\/files$/);
});

test('Raspberry Pi 5: microSD without S.M.A.R.T., NVMe on its base', async ({ page }) => {
  const parts = await inspect(page, 'pi-witness');
  await parts.getByRole('button', { name: /SanDisk Extreme/ }).click();
  const sd = parts.getByRole('region', { name: 'SanDisk Extreme microSDXC 64GB' });
  await expect(sd.getByRole('region', { name: 'Drive health' })).toContainText('S.M.A.R.T. unavailable');
  await expect(sd).toContainText('does not report S.M.A.R.T.');
  await expect(sd).toContainText('/boot/firmware');
  // The File hub is not on this host: no link.
  await expect(sd.getByRole('link', { name: 'Open in Files' })).toHaveCount(0);

  await parts.getByRole('button', { name: /Samsung SSD 980/ }).click();
  const nvme = parts.getByRole('region', { name: 'Samsung SSD 980 500GB' });
  await expect(nvme).toContainText('Endurance used');
  await expect(nvme.getByRole('list', { name: 'Largest folders on /srv/data' })).toContainText('docker');
  await expectNoOverflow(page);
  await expectAccessible(page);
});

test('2D parts cards list the drives too', async ({ page }) => {
  await page.goto('/?device=atlas&inspect=1');
  await page.getByRole('button', { name: '2D', exact: true }).click();
  const cards = page.getByRole('list', { name: 'Part cards' });
  await expect(cards.getByRole('button', { name: /Samsung PM9A3 960GB/ })).toHaveCount(2);
  await expect(cards.getByRole('button', { name: /Seagate Exos 7E10 4TB/ })).toHaveCount(4);
  await expectNoOverflow(page);
  await expectAccessible(page);
});

test('clicking a drive bay in the 3D NAS selects that drive', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'pointer hover on the large desktop canvas');
  await inspect(page, 'vault');
  await page.waitForTimeout(1800); // camera eases in; sweeping earlier can pass the drives before they arrive
  const box = (await page.getByTestId('stage').locator('canvas').boundingBox())!;
  const caption = page.locator('.stage-caption');
  let spot: { x: number; y: number } | null = null;
  for (let y = 0.3; y <= 0.8 && !spot; y += 0.025)
    for (let x = 0.15; x <= 0.85 && !spot; x += 0.025) {
      await page.mouse.move(box.x + box.width * x, box.y + box.height * y);
      if ((await caption.textContent())?.startsWith('WD Red Plus')) spot = { x: box.x + box.width * x, y: box.y + box.height * y };
    }
  expect(spot, 'a drive under the pointer').not.toBeNull();
  await page.mouse.click(spot!.x, spot!.y);
  await expect(page.getByRole('complementary', { name: 'vault parts' }).getByRole('region', { name: 'Drive health' })).toBeVisible();
});

test('drive serials never reach a public route', async ({ request, playwright, baseURL }) => {
  const admin = await (await request.get('/api/hosts')).text();
  const serials = [...new Set([...admin.matchAll(/"serial":"([^"]+)"/g)].map((m) => m[1]!))];
  expect(serials.length).toBeGreaterThanOrEqual(3);
  const anon = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
  const monitors = ((await (await request.get('/api/monitors')).json()) as { monitors: { id: number; isPublic: boolean }[] }).monitors;
  // Routes public in every mode. (/login and /setup are bare forms; in demo mode they redirect
  // into the signed-in app, so they are not public here.)
  const paths = ['/status', '/status/rss.xml', '/api/status/feed', '/api/status/feed?format=atom', '/api/health', ...monitors.filter((m) => m.isPublic).flatMap((m) => [`/api/badge/${m.id}`, `/api/badge/${m.id}?style=uptime`])];
  for (const p of paths) {
    const body = await (await anon.get(p)).text();
    for (const s of serials) expect(body, `${p} leaks ${s}`).not.toContain(s);
  }
  await anon.dispose();
});
