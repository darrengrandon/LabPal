import { expect, expectAccessible, expectNoOverflow, test } from './fixtures';

test('Test alert is recorded: result on the channel, a row in the notification log', async ({ page }) => {
  await page.goto('/monitors?tab=alerts');
  const row = page.getByRole('listitem').filter({ hasText: 'Phone (ntfy)' });
  await row.getByRole('button', { name: 'Test alert' }).click();
  await expect(row.getByRole('status')).toHaveText('Demo mode: test simulated, nothing sent');
  await page.reload();
  await expect(row).toContainText(/Last (test|alert): simulated, /);

  await page.getByRole('link', { name: 'Notification log' }).click();
  await expect(page).toHaveURL(/\/logs\?tab=notifications$/);
  await expect(page.getByRole('tab', { name: 'Notifications' })).toHaveAttribute('aria-selected', 'true');
  const log = page.getByRole('region', { name: 'Notifications' });
  const first = log.getByRole('row').nth(1);
  await expect(first).toContainText('Test');
  await expect(first).toContainText('Phone (ntfy)');
  await expect(first).toContainText('Simulated');
  await expect(first).toContainText('Demo mode, nothing sent');
  await expectNoOverflow(page);
  await expectAccessible(page, 'notification log');
});

test('the notification log lists the demo alerts and filters by outcome', async ({ page }) => {
  await page.goto('/logs?tab=notifications');
  const log = page.getByRole('region', { name: 'Notifications' });
  // The demo's past incidents triggered alerts (simulated: demo mode never sends).
  await expect(log.getByRole('row').filter({ hasText: /Down|Up/ }).first()).toBeVisible();
  await page.getByLabel('Outcome').selectOption('failed');
  await expect(log.getByText('Nothing matches this filter.')).toBeVisible();
  await page.getByLabel('Outcome').selectOption('simulated');
  await expect(log.getByRole('row').nth(1)).toContainText('Simulated');
  const res = await page.request.get('/api/notifications?outcome=simulated&limit=5');
  const body = (await res.json()) as { notifications: { outcome: string }[]; next: string | null };
  expect(body.notifications).toHaveLength(5);
  expect(body.notifications.every((n) => n.outcome === 'simulated')).toBe(true);
  expect(body.next).toMatch(/./);
});
