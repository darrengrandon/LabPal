import { expect, expectAccessible, expectNoOverflow, test } from './fixtures';

test.describe.configure({ mode: 'serial' });

test('system self-check reports each part with icon and text', async ({ page }) => {
  await page.goto('/settings');
  const section = page.getByRole('region', { name: 'System self-check' });
  await expect(section.getByText(/Nothing leaves this machine/)).toBeVisible();
  await section.getByRole('button', { name: 'Run self-check' }).click();
  const list = section.getByRole('list');
  await expect(list.getByRole('listitem')).toHaveCount(5);
  for (const label of ['Database', 'Monitor scheduler', 'Drive health (smartmontools)', 'Docker', 'History retention']) await expect(list.getByText(label, { exact: true })).toBeVisible();
  await expect(list.getByRole('listitem').filter({ hasText: 'Database' })).toContainText('Writable');
  await expect(list.getByRole('listitem').filter({ hasText: 'Monitor scheduler' })).toContainText('Running');
  await expect(list.getByRole('listitem').filter({ hasText: 'Docker' })).toContainText('Demo mode');
  await expect(section.getByText(/^(Everything checked is working|\d+ warnings?|\d+ problems?)/)).toBeVisible();
  await expect(section.getByRole('button', { name: 'Run again' })).toBeEnabled();
  await expectAccessible(page, 'self-check');
  await expectNoOverflow(page);
});

test('the release check is off by default and asks nothing in demo mode', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'mutates shared settings');
  const github: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('github.com')) github.push(r.url());
  });
  await page.goto('/settings');
  const section = page.getByRole('region', { name: 'System self-check' });
  const box = section.getByLabel(/Check GitHub for new LabPal releases/);
  await expect(box).not.toBeChecked();
  try {
    await box.check();
    await expect(section.getByText('Demo mode: no request is made.')).toBeVisible();
    await page.reload();
    await expect(section.getByLabel(/Check GitHub for new LabPal releases/)).toBeChecked();
    await expect(section.getByText('Demo mode: no request is made.')).toBeVisible();
  } finally {
    await section.getByLabel(/Check GitHub for new LabPal releases/).uncheck();
    await expect(section.getByText('Demo mode: no request is made.')).toBeHidden();
  }
  const s = (await (await page.request.get('/api/settings')).json()) as { updateCheck: boolean };
  expect(s.updateCheck).toBe(false);
  expect(github).toEqual([]);
});
