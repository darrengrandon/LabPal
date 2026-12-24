import { expect, expectAccessible, expectNoOverflow, test } from './fixtures';

test('Add device drawer lists LAN candidates, pairs via 1-tap token, and handles live connect', async ({ page }, info) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Add device' }).click();

  const drawer = page.getByRole('complementary', { name: 'Add device' });
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole('heading', { name: 'Found on your network' })).toBeVisible();
  const list = drawer.getByRole('list', { name: 'Discovered devices' });
  await expect(list.getByText('pi-garage.local')).toBeVisible();
  await expect(list.getByText('media-box.local')).toBeVisible();
  await expect(list.getByText('gateway.lan')).toBeVisible();
  await expectNoOverflow(page);
  await expectAccessible(page, 'add device discovery');

  const piRow = list.getByRole('listitem').filter({ hasText: 'pi-garage.local' });
  await piRow.getByRole('button', { name: 'Add' }).click();

  await expect(drawer.getByRole('heading', { name: 'Pair & read hardware' })).toBeVisible();
  const cmd = drawer.getByLabel('Pairing command');
  await expect(cmd).toContainText(/curl -fsSL .+\/pair\/[A-Za-z0-9_-]+ \| sh/);
  const posixText = (await cmd.textContent()) ?? '';
  const tokenMatch = /\/pair\/([A-Za-z0-9_-]+)/.exec(posixText);
  expect(tokenMatch).not.toBeNull();
  const pairToken = tokenMatch![1]!;

  await drawer.getByRole('button', { name: 'Windows (PowerShell)' }).click();
  await expect(cmd).toContainText(`irm '`);
  await expect(cmd).toContainText(`/pair/${pairToken}?os=windows' | iex`);
  await drawer.getByRole('button', { name: 'Linux / macOS' }).click();
  await drawer.getByRole('button', { name: 'Copy command' }).click();
  await expect(drawer.getByText('Waiting for device…')).toBeVisible();
  await expectAccessible(page, 'add device pairing');

  // Desktop only: mutate demo DB once to exercise the full live pairing + monitor creation lifecycle.
  if (info.project.name === 'desktop') {
    const testHostId = 'pair-test-optiplex';
    let createdMonitorId: number | null = null;
    try {
      const scriptRes = await page.request.get(`/pair/${pairToken}`);
      expect(scriptRes.status()).toBe(200);
      expect(await scriptRes.text()).toContain('/api/ingest');

      const psRes = await page.request.get(`/pair/${pairToken}?os=windows`);
      expect(psRes.status()).toBe(200);
      expect(await psRes.text()).toContain('Win32_ComputerSystem');

      const ingestRes = await page.request.post('/api/ingest', {
        headers: { authorization: `Bearer ${pairToken}` },
        data: {
          hostId: testHostId,
          name: 'optiplex-paired',
          archetype: 'auto',
          chassisType: '35',
          model: 'Dell Inc. OptiPlex 3060',
          os: 'Ubuntu 24.04',
          arch: 'x86_64',
          ip: '10.0.0.45',
          telemetry: {
            cpu: 4,
            memUsed: 4_000_000_000,
            memTotal: 16_000_000_000,
            temp: 42,
            rx: 0,
            tx: 0,
            linkUp: true,
            uptimeSec: 3600,
            load: 0.15,
            disks: [{ mount: '/', used: 20_000_000_000, size: 250_000_000_000 }],
          },
        },
      });
      expect(ingestRes.status()).toBe(200);
      expect(await ingestRes.json()).toMatchObject({ ok: true, paired: true, archetype: 'minipc' });

      await expect(drawer.getByText('Connected · Exact hardware loaded')).toBeVisible({ timeout: 10_000 });
      await expect(drawer.getByText('optiplex-paired')).toBeVisible();
      await expect(drawer.getByText(/Mini PC/)).toBeVisible();

      // Back to list and test 1-tap Add as monitor on gateway.lan
      await drawer.getByRole('button', { name: 'Back to discovered devices' }).click();
      const gwRow = drawer.getByRole('listitem').filter({ hasText: 'gateway.lan' });
      await gwRow.getByRole('button', { name: 'Add as monitor' }).click();
      await expect(gwRow.getByText('Monitor added')).toBeVisible();

      const mons = (await (await page.request.get('/api/monitors')).json()) as { monitors: { id: number; name: string }[] };
      createdMonitorId = mons.monitors.find((m) => m.name === 'gateway.lan')?.id ?? null;
    } finally {
      await page.request.delete(`/api/hosts/${testHostId}`).catch(() => undefined);
      if (createdMonitorId) await page.request.delete(`/api/monitors/${createdMonitorId}`).catch(() => undefined);
    }
  }
});
