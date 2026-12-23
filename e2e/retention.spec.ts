import { expect, expectAccessible, expectNoOverflow, test } from './fixtures';

// The tests share the retention setting: one at a time.
test.describe.configure({ mode: 'serial' });

test('history retention: a longer period saves at once, a shorter one is confirmed first', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'mutates shared settings');
  await page.goto('/settings');
  const keep = page.getByLabel('Keep history for');
  await expect(keep).toHaveValue('30');
  await expect(keep.locator('option')).toHaveText(['7 days', '30 days', '90 days', '365 days']);
  try {
    await keep.selectOption('90');
    await expect(page.getByText('History is kept for 90 days.')).toBeVisible();
    await expect(keep).toHaveValue('90');

    // Back to 30: deleting is permanent, so a dialog asks; cancelling changes nothing.
    await keep.selectOption('30');
    const dlg = page.getByRole('dialog', { name: 'Remove older history' });
    await expect(dlg).toBeVisible();
    await expect(dlg).toContainText('older than 30 days are deleted now and cannot be restored');
    await expectAccessible(page, 'retention confirm');
    await dlg.getByRole('button', { name: 'Cancel' }).click();
    await expect(dlg).toBeHidden();
    await expect(keep).toHaveValue('90');
  } finally {
    // The demo only holds 30 days of history, so confirming 30 removes nothing other tests use.
    await keep.selectOption('30');
    const dlg = page.getByRole('dialog', { name: 'Remove older history' });
    if (await dlg.isVisible()) await dlg.getByRole('button', { name: 'Keep 30 days' }).click();
  }
  await expect(page.getByText('History is kept for 30 days; older history is being removed.')).toBeVisible();
  await expect(keep).toHaveValue('30');
});

test('the retention control fits and is accessible', async ({ page }) => {
  await page.goto('/settings');
  await expect(page.getByLabel('Keep history for')).toBeVisible();
  await expectNoOverflow(page);
  await expectAccessible(page, 'settings retention');
});

test('the settings API refuses a retention that is not one of the choices', async ({ page, allowHttp }, info) => {
  test.skip(info.project.name !== 'desktop', 'reads a shared setting another test changes');
  allowHttp(400);
  await page.goto('/settings');
  const res = await page.request.patch('/api/settings', { data: { retentionDays: 45 }, headers: { origin: new URL(page.url()).origin } });
  expect(res.status()).toBe(400);
  expect(((await (await page.request.get('/api/settings')).json()) as { retentionDays: number }).retentionDays).toBe(30);
});
