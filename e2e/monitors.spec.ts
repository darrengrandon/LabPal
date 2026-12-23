import { expect, expectAccessible, test, uid } from './fixtures';

test('create, check, pause, edit and delete a monitor', async ({ page, baseURL, allowHttp }) => {
  allowHttp(400); // the empty submit below is rejected by the API on purpose
  const name = uid('e2e-health');
  await page.goto('/monitors');
  await page.getByRole('button', { name: 'New monitor' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New monitor' });
  await expect(dialog).toBeVisible();
  await expectAccessible(page, 'monitor form');

  // Validation: empty submit shows field errors instead of closing.
  await dialog.getByRole('button', { name: 'Create monitor' }).click();
  await expect(dialog.getByText(/required|at least|invalid/i).first()).toBeVisible();

  // Every type button switches the form.
  for (const t of ['TCP port', 'Ping', 'DNS', 'Docker', 'HTTP(S)']) {
    await dialog.getByRole('button', { name: t, exact: true }).click();
    await expect(dialog.getByRole('button', { name: t, exact: true })).toHaveAttribute('aria-pressed', 'true');
  }
  await dialog.getByLabel('Name').fill(name);
  await dialog.getByLabel('URL').fill(`${baseURL}/api/health`);
  await dialog.getByLabel('Keyword (optional)').fill('"ok":true');
  await dialog.getByRole('button', { name: 'Create monitor' }).click();
  await expect(dialog).toBeHidden();

  // Saving opens the new monitor's detail page; it is also listed.
  await expect(page).toHaveURL(/\/monitors\/\d+$/);
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await page.getByRole('link', { name: 'Monitors' }).first().click();
  await page.getByRole('link', { name: new RegExp(name) }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();

  await page.getByRole('button', { name: 'Check now' }).click();
  await expect(page.getByText(/^Passed/)).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name }).locator('..')).toContainText('Up');

  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Check now' })).toBeDisabled();
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();

  await page.getByRole('button', { name: 'Edit' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit monitor' });
  await expect(edit.getByLabel('Name')).toHaveValue(name);
  await edit.getByLabel('Name').fill(`${name}-renamed`);
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('heading', { level: 1, name: `${name}-renamed` })).toBeVisible();

  await page.getByRole('button', { name: 'Delete' }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete monitor' });
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(confirm).toBeHidden();
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('dialog', { name: 'Delete monitor' }).getByRole('button', { name: 'Delete' }).click();
  await expect(page).toHaveURL(/\/monitors$/);
  await expect(page.getByRole('link', { name: new RegExp(name) })).toHaveCount(0);
});

test('monitor search and status filter, with empty state', async ({ page }) => {
  await page.goto('/monitors');
  const list = page.getByRole('region', { name: 'Monitor list' });
  await page.getByLabel('Search monitors').fill('jellyfin');
  await expect(list.getByRole('link')).toHaveCount(1);
  await page.getByLabel('Search monitors').fill('');
  await page.getByLabel('Filter by status').selectOption('down');
  await expect(list.getByRole('link', { name: /MinIO/ })).toBeVisible();
  await expect(list.getByRole('link', { name: /Jellyfin/ })).toHaveCount(0);
  for (const v of ['up', 'pending', 'maintenance', 'paused', 'all']) await page.getByLabel('Filter by status').selectOption(v);
  await page.getByLabel('Search monitors').fill('zzzz-nothing');
  await expect(page.getByText('Nothing matches')).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.getByLabel('Search monitors')).toHaveValue('');
  await expect(list.getByRole('link').first()).toBeVisible();
});

test('maintenance window: schedule then delete', async ({ page }) => {
  const title = uid('e2e-window');
  await page.goto('/monitors');
  await page.getByRole('tab', { name: 'Maintenance' }).click();
  await expect(page).toHaveURL(/tab=maintenance/);
  await page.getByRole('region', { name: 'Maintenance windows' }).getByRole('button', { name: 'Schedule' }).click();
  const dialog = page.getByRole('dialog', { name: 'Schedule maintenance' });
  await dialog.getByLabel('Title').fill(title);
  await dialog.getByRole('checkbox').first().check();
  await expectAccessible(page, 'maintenance dialog');
  await dialog.getByRole('button', { name: 'Schedule', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(title)).toBeVisible();
  await page.getByRole('button', { name: `Delete ${title}` }).click();
  await page.getByRole('dialog', { name: 'Delete maintenance window' }).getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText(title)).toHaveCount(0);
});

test('alert channels: add, test, toggle and delete', async ({ page }) => {
  const name = uid('e2e-hook');
  await page.goto('/monitors?tab=alerts');
  // Existing demo channel: Test alert is simulated in demo mode.
  await page.getByRole('button', { name: 'Test alert' }).first().click();
  await expect(page.getByRole('status').filter({ hasText: /simulated|delivered/ })).toBeVisible();

  await page.getByRole('button', { name: 'Add channel' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add alert channel' });
  for (const t of ['discord', 'slack', 'telegram', 'ntfy', 'webhook']) await dialog.getByLabel('Service').selectOption(t);
  await dialog.getByLabel('Name').fill(name);
  await dialog.getByLabel('URL (receives JSON POST)').fill('https://example.lan/hook');
  await dialog.getByRole('button', { name: 'Send test' }).click();
  await expect(dialog.getByText(/simulated|delivered/i)).toBeVisible();
  await expectAccessible(page, 'channel dialog');
  await dialog.getByRole('button', { name: 'Save channel' }).click();
  await expect(dialog).toBeHidden();

  const row = page.getByRole('listitem').filter({ hasText: name });
  await expect(row).toBeVisible();
  await row.getByRole('checkbox', { name: 'Enabled' }).uncheck();
  await expect(row.getByRole('checkbox', { name: 'Enabled' })).not.toBeChecked();
  await row.getByRole('checkbox', { name: 'Enabled' }).check();
  await row.getByRole('button', { name: `Delete ${name}` }).click();
  await page.getByRole('dialog', { name: 'Delete alert channel' }).getByRole('button', { name: 'Delete' }).click();
  await expect(row).toHaveCount(0);
});

test('monitor detail shows chart, beats and incidents for a failing monitor', async ({ page }) => {
  await page.goto('/monitors');
  await page.getByRole('link', { name: /MinIO/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: /MinIO/ })).toBeVisible();
  await expect(page.getByText('Recent checks')).toBeVisible();
  await expect(page.getByRole('table')).toBeVisible();
  await expect(page.getByText('Ongoing').first()).toBeVisible();
  await page.getByRole('link', { name: 'Monitors' }).first().click();
  await expect(page).toHaveURL(/\/monitors$/);
});

test('unknown monitor id shows not-found with a way back', async ({ page, allowHttp }) => {
  allowHttp(404);
  // Inside the app shell, (app)/loading.tsx starts streaming, which fixes the HTTP status at 200
  // (documented Next.js behaviour); Next marks the page noindex instead. The UI must still be right.
  await page.goto('/monitors/999999');
  await expect(page.getByRole('heading', { level: 1, name: 'Not found' })).toBeVisible();
  await expect(page.locator('meta[name="robots"][content="noindex"]').first()).toBeAttached();
  await page.getByRole('link', { name: 'Back to rack' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Rack' })).toBeVisible();
});
