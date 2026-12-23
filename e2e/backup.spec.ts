import fs from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, expectAccessible, expectNoOverflow, test, uid } from './fixtures';

const section = (page: Page) => page.getByRole('region', { name: 'Backup and export' });

async function download(page: Page, name: string | RegExp) {
  const wait = page.waitForEvent('download');
  await section(page).getByRole('link', { name }).click();
  const d = await wait;
  return { name: d.suggestedFilename(), body: fs.readFileSync((await d.path())!) };
}

test('backup section is accessible, fits the screen, and restore is off in demo mode', async ({ page }) => {
  await page.goto('/settings');
  await expect(section(page)).toBeVisible();
  await expect(section(page).getByRole('button', { name: 'Restore from snapshot' })).toBeDisabled();
  await expectNoOverflow(page);
  await expectAccessible(page, 'settings backup');
});

test('downloads a database snapshot, the config and every data export', async ({ page }) => {
  await page.goto('/settings');
  const snap = await download(page, 'Download snapshot');
  expect(snap.name).toMatch(/^labpal-backup-\d{8}-\d{4}\.db$/);
  expect(snap.body.subarray(0, 16).toString('latin1')).toBe('SQLite format 3\0');

  const cfg = await download(page, 'Export configuration');
  const json = JSON.parse(cfg.body.toString('utf8'));
  expect(json).toMatchObject({ format: 'labpal-config', version: 1 });
  expect(json.monitors.some((m: { name: string }) => m.name === 'Jellyfin')).toBe(true);

  const inc = await download(page, 'Incidents as CSV');
  expect(inc.name).toMatch(/^labpal-incidents-.*\.csv$/);
  expect(inc.body.toString('utf8').split('\r\n')[0]).toBe('id,monitor_id,monitor,started,resolved,duration_sec,cause,note');
  const mon = await download(page, 'Monitors as JSON');
  expect(JSON.parse(mon.body.toString('utf8')).length).toBeGreaterThan(0);
  const ev = await download(page, 'Events as CSV');
  expect(ev.body.toString('utf8')).toMatch(/^id,time,level,source,message\r\n/);
});

test('imports an Uptime Kuma backup after a preview, and a second import adds nothing', async ({ page }) => {
  const name = uid('kuma');
  const file = {
    name: 'uptime-kuma-backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        version: '1.23.16',
        notificationList: [{ id: 7, name: `${name} hook`, active: 1, config: JSON.stringify({ type: 'webhook', webhookURL: 'https://hooks.example.com/lab' }) }],
        monitorList: [
          { id: 1, name: `${name} web`, type: 'http', url: 'https://example.com/', method: 'GET', interval: 60, maxretries: 1, accepted_statuscodes: ['200-299'], active: 0, notificationIDList: { '7': true } },
          { id: 2, name: `${name} ssh`, type: 'port', hostname: '10.0.0.5', port: 22, interval: 60, active: 0 },
          { id: 3, name: `${name} push`, type: 'push' },
        ],
      }),
    ),
  };
  await page.goto('/settings');
  await section(page).getByLabel('Configuration or Uptime Kuma backup to import').setInputFiles(file);
  const dlg = page.getByRole('dialog', { name: 'Import Uptime Kuma backup' });
  await expect(dlg).toBeVisible();
  await expect(dlg.getByText('2 monitors, 1 alert channel, 0 racks, 0 maintenance windows')).toBeVisible();
  await dlg.getByText('1 item skipped').click();
  await expect(dlg.getByText(/type "push" is not supported/)).toBeVisible();
  await expectAccessible(page, 'import preview');
  await dlg.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dlg).toBeHidden();
  await expect(section(page).getByText(/Imported 2 monitors, 1 alert channel/)).toBeVisible();

  await page.goto('/monitors');
  await page.getByLabel('Search monitors').fill(name);
  await expect(page.getByRole('link', { name: new RegExp(`${name} web`) })).toBeVisible();
  await expect(page.getByRole('link', { name: new RegExp(`${name} ssh`) })).toBeVisible();

  // Same file again: everything exists, so the preview says so and Import is disabled.
  await page.goto('/settings');
  await section(page).getByLabel('Configuration or Uptime Kuma backup to import').setInputFiles(file);
  await expect(dlg.getByText('Everything in this file is already here.')).toBeVisible();
  await expect(dlg.getByRole('button', { name: 'Import', exact: true })).toBeDisabled();
  await dlg.getByRole('button', { name: 'Cancel' }).click();
});

test('round-trips the exported configuration through import', async ({ page }) => {
  await page.goto('/settings');
  const cfg = await download(page, 'Export configuration');
  await section(page).getByLabel('Configuration or Uptime Kuma backup to import').setInputFiles({ name: cfg.name, mimeType: 'application/json', buffer: cfg.body });
  const dlg = page.getByRole('dialog', { name: 'Import configuration' });
  await expect(dlg).toBeVisible();
  await expect(dlg.getByText(/Adds 0 monitors, 0 alert channels/)).toBeVisible();
  await expect(dlg.getByText(/Updates .*rack/)).toBeVisible();
  await dlg.getByRole('button', { name: 'Cancel' }).click();
});

test('rejects files that are not JSON or not a known format', async ({ page, allowHttp }) => {
  allowHttp(400);
  await page.goto('/settings');
  const input = section(page).getByLabel('Configuration or Uptime Kuma backup to import');
  await input.setInputFiles({ name: 'notes.json', mimeType: 'application/json', buffer: Buffer.from('not json at all') });
  await expect(section(page).getByRole('alert')).toHaveText(/notes\.json is not a JSON file/);
  await input.setInputFiles({ name: 'other.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":"world"}') });
  await expect(section(page).getByRole('alert')).toHaveText(/Not a LabPal configuration file or an Uptime Kuma backup/);
});

test('imports a CSV monitor list after a preview; unsupported rows are skipped with a reason', async ({ page }) => {
  const name = uid('csv');
  const csv = ['Friendly Name,Monitor Type,URL,Hostname,Port,Heartbeat Interval,Active', `"${name} web, main",http,https://example.com/,,,60,0`, `${name} ssh,port,,10.0.0.6,22,60,0`, `${name} push,push,,,,,0`].join('\r\n');
  await page.goto('/settings');
  await section(page).getByLabel('Configuration or Uptime Kuma backup to import').setInputFiles({ name: 'monitors.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  const dlg = page.getByRole('dialog', { name: 'Import monitor list' });
  await expect(dlg).toBeVisible();
  await expect(dlg.getByText('2 monitors, 0 alert channels, 0 racks, 0 maintenance windows')).toBeVisible();
  await dlg.getByText('1 item skipped').click();
  await expect(dlg.getByText(/type "push" is not supported/)).toBeVisible();
  await expectAccessible(page, 'csv import preview');
  await dlg.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dlg).toBeHidden();
  await expect(section(page).getByText(/Imported 2 monitors/)).toBeVisible();
  await page.goto('/monitors');
  await page.getByLabel('Search monitors').fill(name);
  await expect(page.getByRole('link', { name: new RegExp(`${name} web, main`) })).toBeVisible();
  await expect(page.getByRole('link', { name: new RegExp(`${name} ssh`) })).toBeVisible();
});

test('a CSV without a name and type header is refused with the reason', async ({ page, allowHttp }) => {
  allowHttp(400);
  await page.goto('/settings');
  await section(page).getByLabel('Configuration or Uptime Kuma backup to import').setInputFiles({ name: 'list.csv', mimeType: 'text/csv', buffer: Buffer.from('url\r\nhttps://example.com/\r\n') });
  await expect(section(page).getByRole('alert')).toHaveText(/needs a header row with at least the columns name and type/);
});
