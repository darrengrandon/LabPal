import { expect, expectAccessible, expectNoOverflow, test, uid } from './fixtures';

test('/join renders a clean 6-character code input with zero overflow or axe violations', async ({ page }) => {
  await page.goto('/join');
  await expect(page.getByRole('heading', { level: 1, name: 'Link this device' })).toBeVisible();
  await expect(page.getByLabel('Pairing code')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Link this device' })).toBeDisabled();
  await expectNoOverflow(page);
  await expectAccessible(page, 'join page');
});

test('/join/[code] pre-fills the code, links the device, and rejects code reuse', async ({ page, allowHttp }) => {
  allowHttp(404);
  const createdRes = await page.request.post('/api/pair', { data: { label: '' } });
  expect(createdRes.status()).toBe(201);
  const { id, code } = (await createdRes.json()) as { id: string; code: string };
  const formatted = `${code.slice(0, 3)}-${code.slice(3)}`;
  const deviceName = uid('phone');
  let hostId: string | null = null;

  try {
    await page.goto(`/join/${code}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Link this device' })).toBeVisible();
    await expect(page.getByLabel('Pairing code')).toHaveValue(formatted);
    await expect(page.getByRole('region', { name: 'Detected device facts' })).toBeVisible();
    await expectNoOverflow(page);
    await expectAccessible(page, 'join prefilled');

    await page.getByLabel('Display name (optional)').fill(deviceName);
    await page.getByRole('button', { name: 'Link this device' }).click();

    await expect(page.getByText('Device linked')).toBeVisible();
    await expect(page.getByText(deviceName)).toBeVisible();
    await expectNoOverflow(page);
    await expectAccessible(page, 'join linked');

    const pairStatus = (await (await page.request.get(`/api/pair?id=${encodeURIComponent(id)}`)).json()) as {
      status: string;
      hostId: string | null;
    };
    expect(pairStatus.status).toBe('connected');
    hostId = pairStatus.hostId;
    expect(hostId).toBeTruthy();

    const hostsRes = (await (await page.request.get('/api/hosts')).json()) as { hosts: { id: string; name: string }[] };
    expect(hostsRes.hosts.some((h) => h.id === hostId && h.name === deviceName)).toBe(true);

    // Reusing the same code fails cleanly with an error notice.
    await page.goto(`/join/${code}`);
    await page.getByRole('button', { name: 'Link this device' }).click();
    await expect(page.getByText(/invalid, expired, or already used/i)).toBeVisible();
  } finally {
    if (hostId) await page.request.delete(`/api/hosts/${hostId}`).catch(() => undefined);
  }
});
