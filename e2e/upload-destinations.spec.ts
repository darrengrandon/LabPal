import { expect, expectAccessible, expectNoOverflow, test, uid } from './fixtures';

test('upload destination picker: places, read-only & unmounted guards, inline mkdir, tray path, recent paths, drag-and-drop', async ({ page, allowHttp }) => {
  allowHttp(400, 403, 409);

  // Verify API allowlist exposes primary + demo USB dock mounts with accurate status.
  const destRes = await page.request.get('/api/files/destinations');
  expect(destRes.status()).toBe(200);
  const { destinations } = (await destRes.json()) as {
    destinations: { id: string; label: string; mounted: boolean; writable: boolean; status: string; freeBytes: number | null }[];
  };
  expect(destinations.map((d) => d.id)).toEqual(
    expect.arrayContaining(['default', 'demo-usb-nvme', 'demo-usb-archive', 'demo-usb-bay2']),
  );
  const nvme = destinations.find((d) => d.id === 'demo-usb-nvme')!;
  expect(nvme).toMatchObject({ mounted: true, writable: true, status: 'ready' });
  expect(typeof nvme.freeBytes).toBe('number');
  expect(destinations.find((d) => d.id === 'demo-usb-archive')).toMatchObject({ mounted: true, writable: false, status: 'readonly' });
  expect(destinations.find((d) => d.id === 'demo-usb-bay2')).toMatchObject({ mounted: false, writable: false, status: 'unmounted' });

  // Server-side rejection for read-only (403), unmounted (409), and unknown root (400).
  expect((await page.request.post('/api/files/upload', { data: { root: 'demo-usb-archive', dir: '', name: 'x.txt', size: 1 } })).status()).toBe(403);
  expect((await page.request.post('/api/files/upload', { data: { root: 'demo-usb-bay2', dir: '', name: 'x.txt', size: 1 } })).status()).toBe(409);
  expect((await page.request.post('/api/files/upload', { data: { root: '../etc', dir: '', name: 'x.txt', size: 1 } })).status()).toBe(400);

  const folderName = uid('e2e-dock');
  await page.goto('/files');
  await expect(page.getByRole('navigation', { name: 'Accessible storage places' })).toBeVisible();

  try {
    // Open Upload to… picker from page header.
    await page.getByRole('button', { name: 'Upload to…' }).click();
    const dlg = page.getByRole('dialog', { name: 'Upload to…' });
    await expect(dlg).toBeVisible();

    const places = dlg.getByRole('region', { name: 'Accessible places' });
    await expect(places.getByRole('button', { name: /Storage/ })).toBeVisible();
    await expect(places.getByRole('button', { name: /USB Dock · NVMe Scratch/ })).toBeVisible();
    await expect(places.getByRole('button', { name: /USB Dock · Archive \(RO\)/ })).toBeVisible();
    await expect(places.getByRole('button', { name: /USB Dock · Bay 2/ })).toBeVisible();
    await expectNoOverflow(page);
    await expectAccessible(page, 'upload destination picker');

    // Read-only target blocks upload with clear inline message and disables controls.
    await places.getByRole('button', { name: /USB Dock · Archive \(RO\)/ }).click();
    await expect(dlg.getByRole('alert')).toContainText(/read-only/i);
    await expect(dlg.getByRole('button', { name: 'Choose files' })).toBeDisabled();
    await expect(dlg.getByRole('button', { name: 'Choose folder' })).toBeDisabled();
    await expect(dlg.getByLabel('New folder name in this location')).toHaveCount(0);

    // Unmounted target blocks upload with clear inline message.
    await places.getByRole('button', { name: /USB Dock · Bay 2/ }).click();
    await expect(dlg.getByRole('alert')).toContainText(/not available|not mounted/i);
    await expect(dlg.getByRole('button', { name: 'Choose files' })).toBeDisabled();

    // Writable USB dock target: create folder inline and upload a file.
    await places.getByRole('button', { name: /USB Dock · NVMe Scratch/ }).click();
    await expect(dlg.getByRole('button', { name: 'Choose files' })).toBeEnabled();
    await dlg.getByLabel('New folder name in this location').fill(folderName);
    await dlg.getByRole('button', { name: 'Create folder' }).click();
    await expect(dlg.getByTestId('picker-selected-path')).toHaveText(`USB Dock · NVMe Scratch / ${folderName}`);

    await dlg.getByTestId('picker-file-input').setInputFiles({
      name: 'dock-note.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Stored on USB dock'),
    });
    await expect(dlg).toHaveCount(0);

    const tray = page.getByRole('region', { name: 'Uploads' });
    await expect(tray).toBeVisible();
    await expect(tray.getByTestId('transfer-dest')).toHaveText(`To: USB Dock · NVMe Scratch / ${folderName}`);
    await expect(tray.getByRole('status')).toHaveText('Done', { timeout: 15_000 });
    await expectNoOverflow(page);
    await expectAccessible(page, 'transfer tray with destination');
    await tray.getByRole('button', { name: 'Clear' }).click();

    // Browse to the dock mount in File Hub and verify the uploaded file is present.
    await page.getByRole('navigation', { name: 'Accessible storage places' }).getByRole('button', { name: /USB Dock · NVMe Scratch/ }).click();
    const contents = page.getByRole('region', { name: 'Folder contents' });
    await contents.getByRole('button', { name: folderName, exact: true }).click();
    await expect(contents.getByRole('button', { name: 'dock-note.txt', exact: true })).toBeVisible();

    // Recent paths shows the just-used dock folder when reopening the picker.
    await page.getByRole('button', { name: 'Upload to…' }).click();
    const dlg2 = page.getByRole('dialog', { name: 'Upload to…' });
    await expect(dlg2.getByRole('region', { name: 'Recent paths' }).getByRole('button', { name: `USB Dock · NVMe Scratch / ${folderName}` })).toBeVisible();
    await dlg2.getByRole('button', { name: 'Cancel' }).click();

    // Drag-and-drop opens the destination picker in confirm mode instead of blindly uploading.
    await page.evaluate(() => {
      const zone = document.querySelector('.dropzone');
      if (!zone) throw new Error('dropzone missing');
      const dt = new DataTransfer();
      dt.items.add(new File(['dropped payload'], 'dropped.txt', { type: 'text/plain' }));
      zone.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    });
    const confirmDlg = page.getByRole('dialog', { name: 'Upload 1 file to…' });
    await expect(confirmDlg).toBeVisible();
    await expect(confirmDlg.getByText('dropped.txt')).toBeVisible();
    await expectNoOverflow(page);
    await expectAccessible(page, 'drag and drop destination picker');
    await confirmDlg.getByRole('button', { name: 'Cancel' }).click();
  } finally {
    await page.request.post('/api/files/op', {
      data: { op: 'delete', root: 'demo-usb-nvme', path: folderName },
    }).catch(() => undefined);
  }
});
