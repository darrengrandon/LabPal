import { expect, expectAccessible, expectNoOverflow, test, uid } from './fixtures';

// Tests here share the quiet hours setting: one at a time.
test.describe.configure({ mode: 'serial' });

test('global quiet hours: set a window over midnight in a time zone, then turn them off', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'mutates shared settings');
  await page.goto('/settings');
  const section = page.getByRole('region', { name: 'Alert quiet hours' });
  await expect(section.getByLabel('From')).toBeDisabled();
  try {
    await section.getByLabel('Hold alerts during quiet hours').check();
    await section.getByLabel('From').fill('22:00');
    await section.getByLabel('Until').fill('07:00');
    await section.getByLabel('Time zone').fill('Europe/Berlin');
    await section.getByRole('button', { name: 'Save quiet hours' }).click();
    await expect(section.getByText('Quiet hours saved: 22:00 to 07:00, Europe/Berlin.')).toBeVisible();
    await expect(section.getByText(/^(Quiet hours are on now|Outside quiet hours now)\.$/)).toBeVisible();
    const s = (await (await page.request.get('/api/settings')).json()) as { quietHours: unknown };
    expect(s.quietHours).toEqual({ enabled: true, start: '22:00', end: '07:00', timeZone: 'Europe/Berlin' });
    await expectAccessible(page, 'quiet hours');
  } finally {
    await page.goto('/settings');
    await section.getByLabel('Hold alerts during quiet hours').uncheck();
    await section.getByRole('button', { name: 'Save quiet hours' }).click();
    await expect(section.getByText('Quiet hours are off.')).toBeVisible();
  }
});

test('an unknown time zone is refused with the reason', async ({ page, allowHttp }, info) => {
  test.skip(info.project.name !== 'desktop', 'mutates shared settings');
  allowHttp(400);
  await page.goto('/settings');
  const section = page.getByRole('region', { name: 'Alert quiet hours' });
  await section.getByLabel('Hold alerts during quiet hours').check();
  await section.getByLabel('Time zone').fill('Mars/Olympus_Mons');
  await section.getByRole('button', { name: 'Save quiet hours' }).click();
  await expect(section.getByRole('alert')).toContainText('Unknown time zone');
});

test('a monitor keeps its own quiet hours and reminder interval', async ({ page, baseURL }) => {
  const name = uid('e2e-quiet');
  await page.goto('/monitors');
  await page.getByRole('button', { name: 'New monitor' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New monitor' });
  await dialog.getByLabel('Name').fill(name);
  await dialog.getByLabel('URL').fill(`${baseURL}/api/health`);
  await dialog.getByLabel('Repeat while down').selectOption('30');
  await dialog.getByLabel('Quiet hours', { exact: true }).selectOption('custom');
  await dialog.getByLabel('Quiet from').fill('01:00');
  await dialog.getByLabel('Quiet until').fill('05:30');
  await expectAccessible(page, 'monitor form with quiet hours');
  await expectNoOverflow(page);
  await dialog.getByRole('button', { name: 'Create monitor' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();

  await page.getByRole('button', { name: 'Edit' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit monitor' });
  await expect(edit.getByLabel('Repeat while down')).toHaveValue('30');
  await expect(edit.getByLabel('Quiet hours', { exact: true })).toHaveValue('custom');
  await expect(edit.getByLabel('Quiet from')).toHaveValue('01:00');
  await expect(edit.getByLabel('Quiet until')).toHaveValue('05:30');
  await edit.getByLabel('Quiet hours', { exact: true }).selectOption('off');
  await expect(edit.getByLabel('Quiet from')).toHaveCount(0);
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(edit).toBeHidden();
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByRole('dialog', { name: 'Edit monitor' }).getByLabel('Quiet hours', { exact: true })).toHaveValue('off');
  await page.getByRole('dialog', { name: 'Edit monitor' }).getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('dialog', { name: 'Delete monitor' }).getByRole('button', { name: 'Delete' }).click();
  await expect(page).toHaveURL(/\/monitors$/);
});
