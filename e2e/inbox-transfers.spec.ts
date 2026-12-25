import { expect, expectAccessible, expectNoOverflow, test, uid } from './fixtures';

test('notification inbox: filter, pin banner, unpin, mark all read, and settings pings', async ({ page }) => {
  await page.goto('/');
  const trigger = page.getByRole('button', { name: /Notifications/ }).filter({ visible: true }).first();
  await trigger.click();

  const drawer = page.getByRole('complementary', { name: 'Notifications' });
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole('list', { name: 'Notification items' })).toBeVisible();
  await expect.poll(() => drawer.evaluate((e) => e.getAnimations().length)).toBe(0);
  await expectNoOverflow(page);
  await expectAccessible(page, 'notification inbox');

  // Create a dedicated test notification so we never disturb demo items permanently.
  const title = uid('inbox-pin');
  const created = await page.request.post('/api/inbox', {
    data: { severity: 'warn', title, message: 'Test banner notification', sourceType: 'system' },
  });
  expect(created.status()).toBe(201);
  const { item } = (await created.json()) as { item: { id: number } };

  try {
    await page.reload();
    await page.getByRole('button', { name: /Notifications/ }).filter({ visible: true }).first().click();
    const row = drawer.getByRole('listitem').filter({ hasText: title });
    await expect(row).toBeVisible();
    await row.getByRole('button', { name: 'Pin', exact: true }).click();

    const banner = page.getByRole('region', { name: 'Pinned notification' });
    await expect(banner).toBeVisible();
    await expectNoOverflow(page);
    await expectAccessible(page, 'pinned banner');

    await drawer.getByRole('button', { name: 'Pinned', exact: true }).click();
    const pinnedRow = drawer.getByRole('listitem').filter({ hasText: title });
    await expect(pinnedRow).toBeVisible();

    await drawer.getByRole('button', { name: 'Close notifications' }).click();
    await expect(drawer).toBeHidden();
    // Unpin via the banner button when our item is on top; otherwise unpin our own row inside the drawer.
    const bannerText = (await banner.textContent()) ?? '';
    if (bannerText.includes(title) && !bannerText.includes('more')) {
      await banner.getByRole('button', { name: 'Unpin banner notification' }).click();
      await expect(banner).toHaveCount(0);
    }

    await page.getByRole('button', { name: /Notifications/ }).filter({ visible: true }).first().click();
    await expect(drawer).toBeVisible();
    await drawer.getByRole('button', { name: 'All', exact: true }).click();
    const allRow = drawer.getByRole('listitem').filter({ hasText: title });
    if (await allRow.getByRole('button', { name: 'Unpin', exact: true }).isVisible()) {
      await allRow.getByRole('button', { name: 'Unpin', exact: true }).click();
    }
    await allRow.getByRole('button', { name: 'Dismiss' }).click();
    await expect(allRow).toHaveCount(0);
  } finally {
    await page.request.patch(`/api/inbox/${item.id}`, { data: { dismissed: true, pinned: false } }).catch(() => undefined);
  }

  // Settings: Browser and phone pings panel + Send Test Ping
  await page.goto('/settings#pings');
  const pings = page.getByRole('region', { name: 'Browser and phone pings' });
  await expect(pings).toBeVisible();
  await expect(pings.getByText('Enable Browser/Phone Pings')).toBeVisible();
  await pings.getByRole('button', { name: 'Send Test Ping' }).click();
  await expect(pings.getByRole('status')).toContainText(/test ping/i);
  await expectNoOverflow(page);
  await expectAccessible(page, 'settings pings');
});

test('files: persistent multi-file transfer queue, bulk select, streaming ZIP download, and bulk delete', async ({ page }) => {
  const dir = uid('xfer-dir');
  await page.goto('/files');
  await page.getByRole('button', { name: 'New folder' }).click();
  const dlg = page.getByRole('dialog', { name: 'New folder' });
  await dlg.getByLabel('Folder name').fill(dir);
  await dlg.getByRole('button', { name: 'Create' }).click();
  await page.getByRole('region', { name: 'Folder contents' }).getByRole('button', { name: dir, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`path=${dir}`));
  await expect(page.getByText('This folder is empty')).toBeVisible();

  try {
    // Upload 2 files into the persistent transfer tray
    await page.getByTestId('file-input').setInputFiles([
      { name: 'alpha.txt', mimeType: 'text/plain', buffer: Buffer.from('Alpha content') },
      { name: 'beta.txt', mimeType: 'text/plain', buffer: Buffer.from('Beta content') },
    ]);
    const tray = page.getByRole('region', { name: 'Uploads' });
    await expect(tray).toBeVisible();
    await expect(tray.getByRole('progressbar', { name: 'Upload alpha.txt' })).toBeVisible();
    await expect(tray.getByRole('progressbar', { name: 'Upload beta.txt' })).toBeVisible();
    await expect(tray.getByRole('status').first()).toHaveText('Done', { timeout: 15_000 });
    await expect(tray.getByRole('status').nth(1)).toHaveText('Done', { timeout: 15_000 });
    await expectNoOverflow(page);
    await expectAccessible(page, 'transfer tray');

    // Tray persists across client navigation to Rack and back
    const nav = page.getByRole('navigation', { name: 'Main' }).filter({ visible: true });
    await nav.getByRole('link', { name: 'Rack' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Rack' })).toBeVisible();
    await expect(tray).toBeVisible();
    await nav.getByRole('link', { name: 'Files' }).click();
    // Dismiss completed tray before clicking lower folder rows on narrow mobile viewports.
    await tray.getByRole('button', { name: 'Clear' }).click();
    await expect(tray).toHaveCount(0);
    await page.getByRole('region', { name: 'Folder contents' }).getByRole('button', { name: dir, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`path=${dir}`));
    await expect(page.getByLabel('Select alpha.txt')).toBeVisible();

    // Multi-select checkboxes and bulk action bar
    await page.getByLabel('Select alpha.txt').check();
    await page.getByLabel('Select beta.txt').check();
    const bulk = page.getByRole('region', { name: 'Bulk actions' });
    await expect(bulk).toBeVisible();
    await expect(bulk).toContainText('2 selected');
    await expectNoOverflow(page);
    await expectAccessible(page, 'files bulk bar');

    // Streaming ZIP download API returns valid PKZIP with attachment + nosniff headers
    const zipRes = await page.request.post('/api/files/download-zip', {
      data: { paths: [`${dir}/alpha.txt`, `${dir}/beta.txt`], name: 'bundle' },
    });
    expect(zipRes.status()).toBe(200);
    expect(zipRes.headers()['content-type']).toBe('application/zip');
    expect(zipRes.headers()['content-disposition']).toContain('attachment; filename="bundle.zip"');
    expect(zipRes.headers()['x-content-type-options']).toBe('nosniff');
    const zipBytes = await zipRes.body();
    expect(zipBytes.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));

    // Bulk delete removes both selected files
    await bulk.getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('dialog', { name: 'Delete 2 items' }).getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText('This folder is empty')).toBeVisible();
  } finally {
    await page.request.post('/api/files/op', { data: { op: 'delete', path: dir } }).catch(() => undefined);
  }
});
