import type { Page } from '@playwright/test';
import { expect, expectAccessible, expectNoOverflow, isMobile, test } from './fixtures';

const palette = (page: Page) => page.getByRole('dialog', { name: 'Command palette' });
const input = (page: Page) => palette(page).getByRole('combobox');

async function openPalette(page: Page, mobile: boolean) {
  if (mobile) {
    await page.getByRole('banner').getByRole('button', { name: 'Search' }).click();
  } else {
    // The shortcut listener attaches on hydration; a press before that does nothing, so retry.
    await expect(async () => {
      if (!(await palette(page).isVisible())) await page.keyboard.press('Control+k');
      await expect(palette(page)).toBeVisible({ timeout: 1000 });
    }).toPass();
  }
  await expect(palette(page)).toBeVisible();
  await expect(input(page)).toBeFocused();
}

/** Types a query, waits until `option` is listed, then picks it with the keyboard or a tap. */
async function choose(page: Page, query: string, option: RegExp, mobile: boolean) {
  await input(page).fill(query);
  const opt = palette(page).getByRole('option', { name: option }).first();
  await expect(opt).toBeVisible();
  if (mobile) {
    await opt.click();
    return;
  }
  // Walk with the arrow keys until the wanted option is the active descendant.
  for (let i = 0; i < 30; i++) {
    if ((await opt.getAttribute('aria-selected')) === 'true') break;
    await page.keyboard.press('ArrowDown');
  }
  await expect(opt).toHaveAttribute('aria-selected', 'true');
  await expect(input(page)).toHaveAttribute('aria-activedescendant', (await opt.getAttribute('id'))!);
  await page.keyboard.press('Enter');
}

test('palette opens, is accessible, lists pages and closes with Escape', async ({ page }, info) => {
  const mobile = isMobile(info.project.name);
  await page.goto('/monitors');
  await openPalette(page, mobile);
  await expect(palette(page).getByRole('group', { name: 'Pages' })).toBeVisible();
  await expect(palette(page).getByRole('group', { name: 'Devices' })).toBeVisible();
  await expect(palette(page).getByRole('status')).toHaveText(/results/);
  await expectNoOverflow(page);
  await expectAccessible(page, 'palette open');

  await input(page).fill('qqqzzzxx');
  await expect(palette(page).getByRole('status')).toContainText('No matches');
  await expect(palette(page).getByRole('option')).toHaveCount(0);
  await expect(input(page)).toHaveAttribute('aria-expanded', 'false');

  await page.keyboard.press('Escape');
  await expect(palette(page)).toBeHidden();
  if (!mobile) {
    // Ctrl+K toggles; focus returns to where it was.
    await page.getByLabel('Search monitors').focus();
    await page.keyboard.press('Control+k');
    await expect(palette(page)).toBeVisible();
    await page.keyboard.press('Control+k');
    await expect(palette(page)).toBeHidden();
    await expect(page.getByLabel('Search monitors')).toBeFocused();
    // The sidebar trigger opens it too.
    await page.getByRole('complementary', { name: 'Primary' }).getByRole('button', { name: /^Search/ }).click();
    await expect(palette(page)).toBeVisible();
    await page.keyboard.press('Escape');
  }
});

test('palette jumps to a monitor', async ({ page }, info) => {
  const mobile = isMobile(info.project.name);
  await page.goto('/');
  await openPalette(page, mobile);
  await choose(page, 'jelly', /Jellyfin.*jellyfin\.lab\.home/i, mobile);
  await expect(page).toHaveURL(/\/monitors\/\d+$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Jellyfin' })).toBeVisible();
  await expect(palette(page)).toBeHidden();
});

test('palette jumps to a device and opens its drawer, also when already on the rack', async ({ page }, info) => {
  const mobile = isMobile(info.project.name);
  await page.goto('/logs');
  await openPalette(page, mobile);
  await choose(page, 'atlas', /^atlas/, mobile);
  await expect(page).toHaveURL(/\/\?device=atlas$/);
  const drawer = page.getByRole('complementary', { name: 'atlas details' });
  await expect(drawer).toBeVisible();
  await drawer.getByRole('button', { name: 'Close details' }).click();
  await expect(page).toHaveURL(/\/$/);

  await openPalette(page, mobile);
  await choose(page, 'vault', /^vault/, mobile);
  await expect(page.getByRole('complementary', { name: 'vault details' })).toBeVisible();
  // Picking the same device again after closing reopens it.
  await page.getByRole('complementary', { name: 'vault details' }).getByRole('button', { name: 'Close details' }).click();
  await openPalette(page, mobile);
  await choose(page, 'vault', /^vault/, mobile);
  await expect(page.getByRole('complementary', { name: 'vault details' })).toBeVisible();
});

test('palette jumps to a container and opens its logs', async ({ page }, info) => {
  const mobile = isMobile(info.project.name);
  await page.goto('/');
  await openPalette(page, mobile);
  await choose(page, 'grafana', /grafana.*grafana\/grafana/i, mobile);
  await expect(page).toHaveURL(/\/docker\?logs=/);
  const logs = page.getByRole('dialog', { name: 'Logs · grafana' });
  await expect(logs).toBeVisible();
  await expect(logs.getByText(/grafana:/).first()).toBeVisible();
  await logs.getByRole('button', { name: 'Close dialog' }).click();
  await expect(page).toHaveURL(/\/docker$/);
});

test('palette finds files and folders and opens the preview', async ({ page }, info) => {
  const mobile = isMobile(info.project.name);
  await page.goto('/');
  await openPalette(page, mobile);
  await choose(page, 'network-plan', /network-plan\.md/, mobile);
  await expect(page).toHaveURL(/\/files\?path=Documents&open=network-plan\.md$/);
  const preview = page.getByRole('dialog', { name: 'network-plan.md' });
  await expect(preview).toBeVisible();
  await expect(preview.getByText('Network plan')).toBeVisible();
  await preview.getByRole('button', { name: 'Close dialog' }).click();
  await expect(page).toHaveURL(/\/files\?path=Documents$/);

  await openPalette(page, mobile);
  await choose(page, 'Manuals', /^Manuals/, mobile);
  await expect(page).toHaveURL(/\/files\?path=Manuals$/);
  await expect(page.getByRole('button', { name: 'ups-runbook.pdf', exact: true })).toBeVisible();
});

test('palette jumps to routes by keyword', async ({ page }, info) => {
  const mobile = isMobile(info.project.name);
  await page.goto('/');
  await openPalette(page, mobile);
  await choose(page, 'outages', /Incident log/, mobile);
  await expect(page).toHaveURL(/\/logs\?tab=incidents$/);
  await expect(page.getByRole('tab', { name: 'Incidents' })).toHaveAttribute('aria-selected', 'true');

  await openPalette(page, mobile);
  await choose(page, 'telegram', /Alert channels/, mobile);
  await expect(page).toHaveURL(/\/monitors\?tab=alerts$/);
  await expect(page.getByRole('tab', { name: 'Alerts' })).toHaveAttribute('aria-selected', 'true');
});
