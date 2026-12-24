import { expect, expectAccessible, expectNoOverflow, isMobile, test } from './fixtures';

test('network map: gateway, switches, hosts, Docker networks and endpoints, with a list equivalent', async ({ page }, info) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Network map' }).click();
  await expect(page).toHaveURL(/\/topology$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Network' })).toBeVisible();
  await expect(page.getByText(/\d+ devices · \d+ monitored endpoints · \d+ Docker networks/)).toBeVisible();

  const map = page.getByRole('region', { name: 'Network map, scrollable' });
  const list = page.getByRole('region', { name: 'Network list' });
  const mapBtn = page.getByRole('button', { name: 'Map', exact: true });
  const listBtn = page.getByRole('button', { name: 'List', exact: true });
  // Phones start on the list, wide screens on the map.
  if (isMobile(info.project.name)) {
    await expect(list).toBeVisible();
    await expect(listBtn).toHaveAttribute('aria-pressed', 'true');
    await mapBtn.click();
  }
  await expect(map).toBeVisible();
  await expect(list).toBeHidden();
  // Nodes are links with status and latency in words.
  await expect(map.getByRole('link', { name: /^Device: atlas \(.*\)\. (Up|Degraded|Down)/ })).toBeVisible();
  await expect(map.getByRole('link', { name: /^Switch: core-sw/ })).toBeVisible();
  await expect(map.locator('[data-kind="bridge"]').first()).toBeVisible();
  // On a desktop the map fits its panel's width: nothing cut off at the right edge.
  if (!isMobile(info.project.name)) expect(await map.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  await expectNoOverflow(page);
  await expectAccessible(page, 'network map');

  await listBtn.click();
  await expect(list).toBeVisible();
  await expect(map).toBeHidden();
  await expect(list.getByText('Docker network').first()).toBeVisible();
  await expect(list.getByRole('link', { name: 'vault', exact: true })).toBeVisible();
  await expect(list).toContainText(/(Up|Degraded), \d+(\.\d)? ms/);
  await expectNoOverflow(page);
  await expectAccessible(page, 'network list');
  await list.getByRole('link', { name: 'vault', exact: true }).click();
  await expect(page.getByRole('complementary', { name: 'vault details' })).toBeVisible();
});
