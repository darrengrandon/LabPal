import { readFileSync } from 'node:fs';
import { expect, expectAccessible, test, uid } from './fixtures';

const contents = (page: import('@playwright/test').Page) => page.getByRole('region', { name: /Folder contents|Search results/ });
const row = (page: import('@playwright/test').Page, name: string | RegExp) =>
  contents(page).getByRole('button', typeof name === 'string' ? { name, exact: true } : { name });

async function action(page: import('@playwright/test').Page, entry: string, label: string) {
  await page.getByRole('button', { name: `Actions for ${entry}` }).click();
  await page.getByRole('dialog', { name: entry }).getByRole(label === 'Download' ? 'link' : 'button', { name: label }).click();
}

test('folder ops, chunked upload with progress, download, rename, move, delete', async ({ page, allowHttp }) => {
  allowHttp(409); // re-uploading an existing name is a conflict until "Replace existing"
  const dir = uid('e2e-dir');
  const dest = uid('e2e-dest');
  await page.goto('/files');

  for (const d of [dir, dest]) {
    await page.getByRole('button', { name: 'New folder' }).click();
    const dlg = page.getByRole('dialog', { name: 'New folder' });
    await dlg.getByLabel('Folder name').fill(d);
    await dlg.getByRole('button', { name: 'Create' }).click();
    await expect(row(page, d)).toBeVisible();
  }

  await row(page, dir).click();
  await expect(page.getByRole('navigation', { name: 'Folder path' }).getByRole('button', { name: dir })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText('This folder is empty')).toBeVisible();
  await expectAccessible(page, 'empty folder');

  // 9 MiB + a few bytes → three 4 MiB chunks.
  const size = 9 * 1024 * 1024 + 7;
  const buf = Buffer.alloc(size);
  for (let i = 0; i < size; i += 4096) buf[i] = (i / 4096) % 251;
  await page.getByTestId('file-input').setInputFiles({ name: 'big.bin', mimeType: 'application/octet-stream', buffer: buf });
  const uploads = page.getByRole('region', { name: 'Uploads' });
  await expect(uploads.getByRole('progressbar', { name: 'Upload big.bin' })).toBeVisible();
  await expect(uploads.getByRole('status')).toHaveText('Done', { timeout: 30_000 });
  await expect(row(page, 'big.bin')).toBeVisible();

  // Same name again → conflict, offered "Replace existing".
  await page.getByTestId('file-input').setInputFiles({ name: 'big.bin', mimeType: 'application/octet-stream', buffer: Buffer.from('small') });
  await uploads.getByRole('button', { name: 'Replace existing' }).click();
  await expect(uploads.getByRole('status').last()).toHaveText('Done');
  await uploads.getByRole('button', { name: 'Clear' }).click();
  await expect(uploads).toHaveCount(0);

  // Restore the large content, then download it and compare bytes.
  await page.getByTestId('file-input').setInputFiles({ name: 'big.bin', mimeType: 'application/octet-stream', buffer: buf });
  await uploads.getByRole('button', { name: 'Replace existing' }).click();
  await expect(uploads.getByRole('status').last()).toHaveText('Done', { timeout: 30_000 });
  const dl = page.waitForEvent('download');
  await action(page, 'big.bin', 'Download');
  const file = await dl;
  expect(file.suggestedFilename()).toBe('big.bin');
  const got = readFileSync(await file.path());
  expect(got.length).toBe(size);
  expect(got.equals(buf)).toBe(true);

  await action(page, 'big.bin', 'Rename');
  const ren = page.getByRole('dialog', { name: 'Rename' });
  await expect(ren.getByLabel('New name')).toHaveValue('big.bin');
  await ren.getByLabel('New name').fill('renamed.bin');
  await ren.getByRole('button', { name: 'Rename' }).click();
  await expect(row(page, 'renamed.bin')).toBeVisible();

  await action(page, 'renamed.bin', 'Move');
  const mv = page.getByRole('dialog', { name: 'Move renamed.bin' });
  await mv.getByRole('button', { name: /Up|Storage/ }).first().click();
  await mv.getByRole('button', { name: dest }).click();
  await mv.getByRole('button', { name: /^Move/ }).last().click();
  await expect(row(page, 'renamed.bin')).toHaveCount(0);

  await page.getByRole('button', { name: 'Up one level' }).click();
  await row(page, dest).click();
  await expect(row(page, 'renamed.bin')).toBeVisible();
  await action(page, 'renamed.bin', 'Delete');
  await page.getByRole('dialog', { name: 'Delete file' }).getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('This folder is empty')).toBeVisible();

  await page.getByRole('navigation', { name: 'Folder path' }).getByRole('button', { name: 'Storage' }).click();
  for (const d of [dir, dest]) {
    await action(page, d, 'Delete');
    await page.getByRole('dialog', { name: 'Delete folder' }).getByRole('button', { name: 'Delete' }).click();
    await expect(row(page, d)).toHaveCount(0);
  }
});

test('preview image, text, pdf and search', async ({ page }) => {
  await page.goto('/files');
  await row(page, 'Media').click();
  await row(page, 'rack-front.png').click();
  const img = page.getByRole('dialog', { name: 'rack-front.png' }).getByRole('img', { name: 'rack-front.png' });
  await expect(img).toBeVisible();
  expect(await img.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  await expectAccessible(page, 'image preview');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Up one level' }).click();
  await row(page, 'Documents').click();
  await row(page, 'network-plan.md').click();
  await expect(page.getByLabel('Contents of network-plan.md')).toContainText(/\S/);
  await page.getByRole('dialog', { name: 'network-plan.md' }).getByRole('button', { name: 'Close dialog' }).click();

  await page.getByRole('navigation', { name: 'Folder path' }).getByRole('button', { name: 'Storage' }).click();
  await page.getByLabel('Search files in this folder').fill('runbook');
  await expect(contents(page)).toHaveAttribute('aria-label', 'Search results');
  await row(page, /^ups-runbook\.pdf/).click();
  await expect(page.getByTitle('PDF preview of ups-runbook.pdf')).toBeVisible();
  await page.keyboard.press('Escape');

  await page.getByLabel('Search files in this folder').fill('no-such-file-xyz');
  await expect(page.getByText('No matches')).toBeVisible();
});

test('file API refuses path traversal', async ({ request }) => {
  for (const p of ['../', '..%2F..%2Fetc', '/etc/passwd', 'Documents/../../']) {
    const res = await request.get(`/api/files/list?path=${p}`);
    expect(res.status(), p).toBeGreaterThanOrEqual(400);
  }
  const raw = await request.get('/api/files/raw?path=../../../etc/passwd');
  expect(raw.status()).toBeGreaterThanOrEqual(400);
});

test('missing folder shows an error state with a way back', async ({ page, allowHttp }) => {
  allowHttp(404);
  await page.goto('/files?path=does-not-exist-e2e');
  // Scoped: Next's route announcer is also role=alert (empty, mounted after hydration).
  await expect(page.getByRole('region', { name: 'Folder contents' }).getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: 'Back to storage root' }).click();
  await expect(row(page, 'Documents')).toBeVisible();
});
