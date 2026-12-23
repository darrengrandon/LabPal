import { expect, expectAccessible, test } from './fixtures';

test('docker: filter, live logs, actions gated by setting', async ({ page }, info) => {
  await page.goto('/docker');
  const table = page.getByRole('region', { name: 'Containers' });
  await expect(table.getByText('jellyfin', { exact: true })).toBeVisible();

  await page.getByLabel('Filter containers').selectOption('stopped');
  await expect(table.getByText('jellyfin', { exact: true })).toHaveCount(0);
  await page.getByLabel('Filter containers').selectOption('running');
  await expect(table.getByText('jellyfin', { exact: true })).toBeVisible();
  await page.getByLabel('Filter containers').selectOption('all');

  await page.getByRole('button', { name: 'Logs for jellyfin' }).click();
  const logs = page.getByRole('dialog', { name: /jellyfin/ });
  await expect(logs.getByLabel('Container log output')).toContainText(/\S/, { timeout: 15_000 });
  await expectAccessible(page, 'docker logs');
  await logs.getByRole('button', { name: 'Close dialog' }).click();
  await expect(logs).toBeHidden();

  // Actions are off by default: buttons disabled with an explanation.
  await expect(page.getByText(/Turn them on in/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Restart jellyfin' })).toBeDisabled();

  // The settings toggle is global state: only one project flips it.
  test.skip(info.project.name !== 'desktop', 'mutates shared settings');
  await page.goto('/settings');
  const toggle = page.getByRole('checkbox', { name: /Allow container start/ });
  await toggle.check();
  await expect(page.getByText('Container actions enabled.')).toBeVisible();
  try {
    await page.goto('/docker');
    await page.getByRole('button', { name: 'Restart jellyfin' }).click();
    await page.getByRole('dialog', { name: /Restart/ }).getByRole('button', { name: 'Restart' }).click();
    await expect(page.getByText('jellyfin: restart sent.')).toBeVisible();

    await page.getByRole('button', { name: 'Stop grafana' }).click();
    await page.getByRole('dialog', { name: /Stop/ }).getByRole('button', { name: 'Stop' }).click();
    await expect(page.getByText('grafana: stop sent.')).toBeVisible();
    await page.getByRole('button', { name: 'Start grafana' }).click();
    await expect(page.getByText('grafana: start sent.')).toBeVisible();

    await page.getByRole('button', { name: 'Prune stopped' }).click();
    await page.getByRole('dialog', { name: /Prune/ }).getByRole('button', { name: /Prune/ }).click();
    await expect(page.getByText(/Removed \d+ stopped/)).toBeVisible();
  } finally {
    await page.goto('/settings');
    await page.getByRole('checkbox', { name: /Allow container start/ }).uncheck();
    await expect(page.getByText('Container actions disabled.')).toBeVisible();
  }
});

test('logs: tabs and filters', async ({ page }) => {
  await page.goto('/logs');
  await expect(page.getByRole('tab', { name: 'Events' })).toHaveAttribute('aria-selected', 'true');
  const events = page.getByRole('region', { name: 'Events' });
  await expect(events.getByRole('row').nth(1)).toBeVisible();
  for (const lvl of ['info', 'warn', 'error', '']) await page.getByLabel('Level').selectOption(lvl);
  const sources = await page.getByLabel('Source').locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
  expect(sources.length).toBeGreaterThan(2);
  for (const s of sources) await page.getByLabel('Source').selectOption(s);
  await page.getByLabel('Level').selectOption('error');
  await page.getByLabel('Source').selectOption('docker');
  await expect(page.getByText(/No events|docker/).first()).toBeVisible();
  await page.getByRole('tab', { name: 'Incidents' }).click();
  await expect(page.getByRole('region', { name: 'Incidents' }).getByText(/MinIO/).first()).toBeVisible();
});

test('settings: rack, host fields, title and agent token', async ({ page, context }, info) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Hardware' })).toBeVisible();
  await expectAccessible(page, 'settings');

  await page.getByRole('button', { name: 'Copy token' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Token copied.' })).toBeVisible();

  // Demo mode has no login, so no password form; regenerating the token is disabled.
  await expect(page.getByRole('heading', { name: 'Account' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Regenerate token' })).toBeDisabled();
  await page.getByRole('button', { name: 'Copy command' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Command copied.' })).toBeVisible();

  test.skip(info.project.name !== 'desktop', 'mutates shared settings');
  await page.getByRole('button', { name: 'Add rack' }).click();
  await expect(page.getByRole('button', { name: 'Add rack' })).toHaveAttribute('aria-expanded', 'true');
  await page.getByLabel('Rack name').fill('Rack E2E');
  await page.getByLabel('Width').selectOption('10');
  await page.getByLabel('Height (U)').fill('6');
  await page.getByRole('button', { name: 'Create rack' }).click();
  const rackRow = page.getByRole('listitem').filter({ has: page.locator('strong', { hasText: /^Rack E2E$/ }) });
  await expect(rackRow).toContainText('10″ · 6U');
  await rackRow.getByRole('button', { name: 'Remove rack' }).click();
  await expect(rackRow).toHaveCount(0);

  // Host fields: 3D model select patches the host; restore afterwards.
  const model = page.getByLabel('3D model').first();
  const prev = await model.inputValue();
  await model.selectOption('tower');
  await expect(model).toHaveValue('tower');
  await model.selectOption(prev);
  await expect(model).toHaveValue(prev);

  const title = page.getByLabel('Public status page title');
  const old = await title.inputValue();
  await title.fill('E2E Lab');
  await page.getByRole('button', { name: 'Save title' }).click();
  await expect(page.getByText('Status page title saved.')).toBeVisible();
  await page.goto('/status');
  await expect(page.getByRole('heading', { level: 1, name: 'E2E Lab' })).toBeVisible();
  await page.goto('/settings');
  await page.getByLabel('Public status page title').fill(old);
  await page.getByRole('button', { name: 'Save title' }).click();
  await expect(page.getByText('Status page title saved.')).toBeVisible();
});

test('link-local targets: off by default, toggled from Settings, recorded in the event log', async ({ page, request }, info) => {
  await page.goto('/settings');
  const toggle = page.getByRole('checkbox', { name: /Allow checks and alerts to reach link-local addresses/ });
  await expect(toggle).not.toBeChecked();
  await expect(page.getByText(/169\.254\.x\.x and fe80:: include cloud metadata services/)).toBeVisible();
  test.skip(info.project.name !== 'desktop', 'mutates shared settings');
  await toggle.check();
  await expect(page.getByText('Link-local targets allowed.')).toBeVisible();
  try {
    expect(((await (await request.get('/api/settings')).json()) as { allowLinkLocal: boolean }).allowLinkLocal).toBe(true);
    const ev = (await (await request.get('/api/events?source=system&limit=5')).json()) as { events: { message: string }[] };
    expect(ev.events[0]?.message).toBe('Link-local targets allowed for checks and alerts');
  } finally {
    await toggle.uncheck();
    await expect(page.getByText('Link-local targets blocked.')).toBeVisible();
  }
});
