import { expect, expectAccessible, expectNoOverflow, test } from './fixtures';

// Runs against a fresh (non-demo) install. Order matters: setup, then the signed-in flows.
test.describe.configure({ mode: 'serial' });

const PASSWORD = 'correct-horse-battery';

test('APIs refuse anonymous access before setup', async ({ request }) => {
  expect((await request.get('/api/monitors')).status()).toBe(401);
  expect((await request.get('/api/files/list')).status()).toBe(401);
  expect((await request.post('/api/ingest', { data: {} })).status()).toBe(401);
  expect((await request.get('/api/health')).status()).toBe(200);
});

test('setup wizard: discover, name this machine, set the admin password', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/setup$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Set up LabPal' })).toBeVisible();
  await expect(page.getByText('Not mounted')).toBeVisible();
  await expectAccessible(page, 'setup step 1');
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page.getByLabel('Display name')).not.toHaveValue('');
  await page.getByLabel('Display name').fill('lab-server');
  await page.getByLabel('Hardware type').selectOption('minipc');
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByLabel('Display name')).toHaveValue('lab-server');
  await page.getByRole('button', { name: 'Continue' }).click();

  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Repeat password').fill('something-else');
  await page.getByRole('button', { name: 'Finish setup' }).click();
  await expect(page.getByText(/do not match/i)).toBeVisible();
  await page.getByLabel('Repeat password').fill(PASSWORD);
  await expectAccessible(page, 'setup step 3');
  await page.getByRole('button', { name: 'Finish setup' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Rack' })).toBeVisible();
  await expect(page.getByText('lab-server').first()).toBeVisible({ timeout: 20_000 });
});

test('empty states on a fresh install', async ({ page }) => {
  await login(page);
  await page.goto('/monitors');
  await expect(page.getByText('No monitors yet')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create the first monitor' })).toBeVisible();
  await expectAccessible(page, 'monitors empty');
  await page.getByRole('tab', { name: 'Maintenance' }).click();
  await expect(page.getByText('No maintenance scheduled')).toBeVisible();
  await page.getByRole('tab', { name: 'Alerts' }).click();
  await expect(page.getByText('No alert channels')).toBeVisible();
  await page.goto('/files');
  await expect(page.getByText('This folder is empty')).toBeVisible();
  await page.goto('/docker');
  await expect(page.getByText('Docker is not reachable')).toBeVisible();
  await expectAccessible(page, 'docker unreachable');
  await page.goto('/status');
  await expect(page.getByText('No public monitors')).toBeVisible();
  for (const p of ['/', '/monitors', '/files', '/docker', '/logs', '/settings', '/status']) {
    await page.goto(p);
    await expectNoOverflow(page);
  }
});

test('setup cannot be repeated', async ({ request }) => {
  const res = await request.post('/api/setup', { data: { name: 'x', archetype: 'sbc', password: 'another-password' } });
  expect(res.status()).toBeGreaterThanOrEqual(400);
});

test('sign out, wrong password, sign in, change password', async ({ page, allowHttp }) => {
  allowHttp(400, 401); // wrong current password, wrong login password
  await login(page);
  await page.goto('/settings');
  await page.getByLabel('Current password').fill('wrong-password');
  await page.getByLabel('New password').fill('long-enough-123');
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByText('Current password is wrong').first()).toBeVisible();
  await page.getByLabel('Current password').fill(PASSWORD);
  await page.getByLabel('New password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByText(/Password changed/)).toBeVisible();

  await page.getByRole('region', { name: 'Account' }).getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expectAccessible(page, 'login');
  await page.getByLabel('Password').fill('nope-nope-nope');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText(/wrong|invalid|incorrect/i).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Public status page' })).toHaveAttribute('href', '/status');
  await page.goto('/monitors');
  await expect(page).toHaveURL(/\/login/);
});

async function login(page: import('@playwright/test').Page) {
  await page.goto('/login');
  if (!/\/login/.test(page.url())) return;
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Rack' })).toBeVisible();
}
