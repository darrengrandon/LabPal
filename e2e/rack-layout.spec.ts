import type { Page } from '@playwright/test';
import { expect, expectAccessible, expectNoOverflow, test, uid } from './fixtures';

async function hostsApi(page: Page) {
  return (await (await page.request.get('/api/hosts')).json()) as { hosts: { id: string; name: string; rackId: string | null; rackU: number | null }[]; racks: { id: string; name: string; width: string; units: number }[] };
}

test('camera presets switch the 3D view and report which one is active', async ({ page }) => {
  await page.goto('/');
  const stage = page.getByTestId('stage');
  await expect(stage).toHaveAttribute('data-mode', '3d');
  const canvas = stage.locator('canvas');
  await expect(canvas).toBeVisible();
  const camera = page.getByRole('group', { name: 'Camera' });
  await expect(camera.getByRole('button', { name: 'Iso' })).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(800);

  await camera.getByRole('button', { name: 'Front' }).click();
  await expect(camera.getByRole('button', { name: 'Front' })).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(1200);
  const front = await canvas.screenshot();
  await camera.getByRole('button', { name: 'Rear' }).click();
  await expect(camera.getByRole('button', { name: 'Iso' })).toHaveAttribute('aria-pressed', 'false');
  await page.waitForTimeout(1200);
  const rear = await canvas.screenshot();
  expect(front.equals(rear), 'front and rear views render differently').toBe(false);

  await page.getByRole('button', { name: 'Fit view' }).click();
  await expect(camera.getByRole('button', { name: 'Rear' })).toHaveAttribute('aria-pressed', 'true');
  await camera.getByRole('button', { name: 'Iso' }).click();
  await expectNoOverflow(page);
  await expectAccessible(page, 'rack camera presets');
});

test('server refuses overlapping or out-of-rack slots', async ({ page, allowHttp }, info) => {
  test.skip(info.project.name !== 'desktop', 'API only; runs next to the desktop editor test, which moves demo devices');
  allowHttp(400, 409);
  const { hosts, racks } = await hostsApi(page);
  const rack = racks[0]!;
  const placed = hosts.filter((h) => h.rackId === rack.id && h.rackU !== null);
  const [a, b] = placed;
  expect(a && b, 'demo rack has two placed devices').toBeTruthy();
  const overlap = await page.request.patch(`/api/hosts/${a!.id}`, { data: { rackId: rack.id, rackU: b!.rackU } });
  expect(overlap.status()).toBe(409);
  expect((await overlap.json()).error).toMatch(/overlap/);
  const outside = await page.request.patch(`/api/hosts/${a!.id}`, { data: { rackId: rack.id, rackU: rack.units + 1 } });
  expect(outside.status()).toBe(409);
  const shrink = await page.request.patch(`/api/racks/${rack.id}`, { data: { units: 4 } });
  expect(shrink.status()).toBe(409);
  const desk = hosts.find((h) => h.id === 'vault')!;
  expect((await page.request.patch(`/api/hosts/${desk.id}`, { data: { rackId: rack.id, rackU: 1 } })).status()).toBe(400);
  // Nothing moved.
  const after = await hostsApi(page);
  expect(after.hosts.find((h) => h.id === a!.id)!.rackU).toBe(a!.rackU);
});

test('rack editor: place, reorder, take out, and switch the frame width', async ({ page, allowHttp }, info) => {
  test.skip(info.project.name !== 'desktop', 'mutates the shared demo layout');
  allowHttp(409);
  const name = uid('Rack');
  const before = await hostsApi(page);
  const sw = before.hosts.find((h) => h.id === 'core-sw')!;
  const edge = before.hosts.find((h) => h.id === 'edge-01')!;

  await page.goto('/settings');
  await page.getByRole('button', { name: 'Add rack' }).click();
  await page.getByLabel('Rack name').fill(name);
  await page.getByLabel('Width').selectOption('19');
  await page.getByLabel('Height (U)').fill('5');
  await page.getByRole('button', { name: 'Create rack' }).click();
  const row = page.getByRole('listitem').filter({ has: page.locator('strong', { hasText: new RegExp(`^${name}$`) }) });
  await expect(row).toContainText('19″ · 5U');

  await row.getByRole('button', { name: 'Slots' }).click();
  await expect(row.getByRole('button', { name: 'Slots' })).toHaveAttribute('aria-expanded', 'true');
  const map = row.getByRole('list', { name: `${name} slots, top to bottom` });
  await expect(map.getByText('Empty, 5U')).toBeVisible();
  await expectAccessible(page, 'rack editor empty');

  // Place the switch in the empty range: it lands on the bottom slot.
  await map.getByLabel('Place a device at U1–5').selectOption('core-sw');
  await expect(map.getByText('core-sw')).toBeVisible();
  await expect(map.getByRole('listitem').filter({ hasText: 'core-sw' })).toContainText('U1');
  await map.getByLabel('Place a device at U2–5').selectOption('edge-01');
  await expect(map.getByRole('listitem').filter({ hasText: 'edge-01' })).toContainText('U2');

  // Move the switch up past edge-01: they swap order.
  await map.getByRole('button', { name: 'Move core-sw up' }).click();
  await expect(map.getByRole('listitem').filter({ hasText: 'core-sw' })).toContainText('U3');
  await expect(map.getByRole('button', { name: 'Move core-sw down' })).toBeEnabled();
  await map.getByRole('button', { name: 'Move core-sw up' }).click();
  await expect(map.getByRole('listitem').filter({ hasText: 'core-sw' })).toContainText('U4');
  await map.getByRole('button', { name: 'Move core-sw up' }).click();
  await expect(map.getByRole('listitem').filter({ hasText: 'core-sw' })).toContainText('U5');
  await expect(map.getByRole('button', { name: 'Move core-sw up' })).toBeDisabled();

  // Shrinking below the top device is refused with a reason.
  const res = await page.request.patch(`/api/racks/${(await hostsApi(page)).racks.find((r) => r.name === name)!.id}`, { data: { units: 4 } });
  expect(res.status()).toBe(409);
  expect((await res.json()).error).toMatch(/slot 5/);

  // Width toggle.
  await row.getByRole('group', { name: `${name} frame` }).getByRole('button', { name: '10″' }).click();
  await expect(row).toContainText('10″ · 5U');
  await expect(row.getByRole('button', { name: '10″' })).toHaveAttribute('aria-pressed', 'true');

  await map.getByRole('button', { name: `Take edge-01 out of ${name}` }).click();
  await expect(map.getByRole('button', { name: 'Move edge-01 up' })).toHaveCount(0);
  await expect(row.getByText(/Not placed: edge-01/)).toBeVisible();
  await expectNoOverflow(page);
  await expectAccessible(page, 'rack editor with devices');

  // Restore the demo layout, then remove the test rack.
  for (const h of [sw, edge]) {
    const r = await page.request.patch(`/api/hosts/${h.id}`, { data: { rackId: h.rackId, rackU: h.rackU } });
    expect(r.status(), `restore ${h.id}`).toBe(200);
  }
  await row.getByRole('button', { name: 'Remove rack' }).click();
  await expect(row).toHaveCount(0);
  const after = await hostsApi(page);
  expect(after.hosts.find((h) => h.id === 'core-sw')).toMatchObject({ rackId: sw.rackId, rackU: sw.rackU });
});

test('Settings overrides for bay layout and switch model persist and drive the Inspector', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'mutates shared demo hosts');
  try {
    await page.goto('/settings');
    await page.locator('#hb-atlas').selectOption('25');
    await page.locator('#hs-core-sw').selectOption('mikrotik-crs328');
    await expect.poll(async () => {
      const { hosts } = (await (await page.request.get('/api/hosts')).json()) as { hosts: { id: string; bayLayout: string | null; switchModel: string | null }[] };
      return [hosts.find((h) => h.id === 'atlas')?.bayLayout, hosts.find((h) => h.id === 'core-sw')?.switchModel];
    }).toEqual(['25', 'mikrotik-crs328']);

    await page.reload();
    await expect(page.locator('#hb-atlas')).toHaveValue('25');
    await expect(page.locator('#hs-core-sw')).toHaveValue('mikrotik-crs328');

    // Inspector reflects bay override on atlas
    await page.goto('/?device=atlas&inspect=1');
    const atlas = page.getByRole('complementary', { name: 'atlas parts' });
    await expect(atlas).toBeVisible();
    await atlas.getByRole('button', { name: /Drive bays/ }).click();
    await expect(atlas).toContainText('8 × 2.5″ SFF');
    await expectNoOverflow(page);
    await expectAccessible(page, 'inspector bay override');

    // Inspector reflects switch model override on core-sw
    await page.goto('/?device=core-sw&inspect=1');
    const sw = page.getByRole('complementary', { name: 'core-sw parts' });
    await expect(sw).toBeVisible();
    await expect(sw).toContainText('Matched model: MikroTik CRS328-24P-4S+RM');
    await sw.getByRole('button', { name: /PoE budget/ }).click();
    await expect(sw).toContainText('500 W');
    await expectNoOverflow(page);
    await expectAccessible(page, 'inspector switch model override');
  } finally {
    await page.request.patch('/api/hosts/atlas', { data: { bayLayout: null } });
    await page.request.patch('/api/hosts/core-sw', { data: { switchModel: null } });
  }
});
