import { expect, expectAccessible, expectNoOverflow, test } from './fixtures';

test('power: per-device and rack cost on Rack, a drawer stat, and the price in Settings', async ({ page }) => {
  await page.goto('/');
  const panel = page.getByRole('region', { name: 'Power', exact: true });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('$0.28 / kWh');
  const table = panel.getByRole('table', { name: /Power draw and running cost per device/ });
  await expect(table.getByRole('columnheader', { name: 'Month' })).toBeVisible();
  const atlas = table.getByRole('row', { name: /^atlas/ });
  await expect(atlas).toContainText(/\d+ W/);
  await expect(atlas).toContainText(/\$\d/);
  await expect(table.getByRole('row', { name: /^Rack/ })).toContainText(/\d+ W.*\$[\d,]+.*\$[\d,]+/);
  await expect(panel).toContainText(/estimated from class, load and drives/);
  await expectNoOverflow(page);
  await expectAccessible(page, 'rack power panel');

  await page.getByRole('button', { name: /^pi-witness/ }).first().click();
  const drawer = page.getByRole('complementary', { name: 'pi-witness details' });
  await expect(drawer.getByText('Power', { exact: true })).toBeVisible();
  await expect(drawer.getByText('Cost', { exact: true })).toBeVisible();

  await page.goto('/settings');
  const section = page.getByRole('region', { name: 'Power cost' });
  const price = section.getByLabel('Price per kWh');
  await expect(price).toHaveValue('0.28');
  await price.fill('abc');
  await section.getByRole('button', { name: 'Save price' }).click();
  await expect(section).toContainText('Enter a price between 0 and 10 per kWh');
  await price.fill('');
  await section.getByRole('button', { name: 'Save price' }).click();
  await expect(section).toContainText('Electricity price cleared');
  await expectAccessible(page, 'settings power');
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Power', exact: true })).toContainText('No price set');
  await expect(page.getByRole('region', { name: 'Power', exact: true }).getByRole('columnheader', { name: 'Per month' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Power', exact: true })).toContainText(/\d+(\.\d)? kWh/);

  // Restore the demo price for the other tests.
  await page.goto('/settings');
  await page.getByRole('region', { name: 'Power cost' }).getByLabel('Price per kWh').fill('0.28');
  await page.getByRole('region', { name: 'Power cost' }).getByRole('button', { name: 'Save price' }).click();
  await expect(page.getByRole('region', { name: 'Power cost' })).toContainText('Electricity price saved.');
});
