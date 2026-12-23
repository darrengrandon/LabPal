import { expect, expectAccessible, expectNoOverflow, test } from './fixtures';

type Mon = { id: number; name: string; isPublic: boolean };
const monitorsApi = async (page: import('@playwright/test').Page) => ((await (await page.request.get('/api/monitors')).json()) as { monitors: Mon[] }).monitors;

test('status page: description, incident notes, feed link; accessible, fits', async ({ page }) => {
  await page.goto('/status');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  // The demo seeds a public note on the latest resolved public incident.
  await expect(page.getByText('The upstream provider had a routing fault.')).toBeVisible();
  await expect(page.locator('link[rel="alternate"][type="application/rss+xml"]')).toHaveAttribute('href', /\/status\/rss\.xml$/);
  await expect(page.getByRole('link', { name: 'Incidents feed (RSS)' })).toHaveAttribute('href', '/status/rss.xml');
  await expectNoOverflow(page);
  await expectAccessible(page, 'status');
});

test('RSS feed lists the public incidents with their notes', async ({ page }) => {
  const res = await page.request.get('/status/rss.xml');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('application/rss+xml');
  const xml = await res.text();
  expect(xml).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>\n<rss version="2.0"><channel>/);
  expect(xml).toContain('The upstream provider had a routing fault.');
  // Private monitors never appear.
  const priv = (await monitorsApi(page)).filter((m) => !m.isPublic);
  expect(priv.length).toBeGreaterThan(0);
  for (const m of priv) expect(xml).not.toContain(`<title>${m.name} `);
});

test('Atom and RSS at /api/status/feed: the same public incidents; the page links the Atom form', async ({ page }) => {
  await page.goto('/status');
  await expect(page.locator('link[rel="alternate"][type="application/atom+xml"]')).toHaveAttribute('href', /\/api\/status\/feed\?format=atom$/);
  await expect(page.getByRole('link', { name: 'Atom' })).toHaveAttribute('href', '/api/status/feed?format=atom');
  const atom = await page.request.get('/api/status/feed?format=atom');
  expect(atom.status()).toBe(200);
  expect(atom.headers()['content-type']).toBe('application/atom+xml; charset=utf-8');
  expect(atom.headers()['x-content-type-options']).toBe('nosniff');
  const xml = await atom.text();
  expect(xml).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>\n<feed xmlns="http:\/\/www.w3.org\/2005\/Atom">/);
  expect(xml).toContain('The upstream provider had a routing fault.');
  expect(xml).toMatch(/<link rel="self" type="application\/atom\+xml" href="http:\/\/[^"]+\/api\/status\/feed\?format=atom"\/>/);
  for (const m of (await monitorsApi(page)).filter((x) => !x.isPublic)) expect(xml).not.toContain(`<title>${m.name} `);
  const rss = await page.request.get('/api/status/feed');
  expect(rss.headers()['content-type']).toBe('application/rss+xml; charset=utf-8');
  expect(await rss.text()).toBe(await (await page.request.get('/status/rss.xml')).text());
});

test('a status page notice set in Settings shows on /status, and removing it hides it', async ({ page }) => {
  await page.goto('/settings');
  const notice = page.getByLabel('Status page notice');
  await notice.fill('Planned work on the storage shelf, Saturday 09:00 to 11:00 UTC.\nExpect short outages.');
  await page.getByRole('button', { name: 'Save notice' }).click();
  await expect(page.getByText('Status page notice saved.')).toBeVisible();
  try {
    await page.goto('/status');
    const section = page.getByRole('region', { name: 'Notice' });
    await expect(section).toContainText('Planned work on the storage shelf');
    await expectAccessible(page, 'status with notice');
  } finally {
    await page.goto('/settings');
    await page.getByLabel('Status page notice').fill('');
    await page.getByRole('button', { name: 'Save notice' }).click();
    await expect(page.getByText('Status page notice removed.')).toBeVisible();
  }
  await page.goto('/status');
  await expect(page.getByRole('region', { name: 'Notice' })).toHaveCount(0);
});

test('badges: public monitors only, uptime and status styles, safe headers', async ({ page }) => {
  const mons = await monitorsApi(page);
  const pub = mons.find((m) => m.isPublic)!;
  const priv = mons.find((m) => !m.isPublic)!;

  const up = await page.request.get(`/api/badge/${pub.id}`);
  expect(up.status()).toBe(200);
  expect(up.headers()['content-type']).toBe('image/svg+xml; charset=utf-8');
  expect(up.headers()['x-content-type-options']).toBe('nosniff');
  expect(up.headers()['content-security-policy']).toContain("default-src 'none'");
  const svg = await up.text();
  expect(svg).toContain(`aria-label="${pub.name}: `);
  expect(svg).toMatch(/\d+(\.\d+)?%|no data/);

  const st = await (await page.request.get(`/api/badge/${pub.id}?style=status`)).text();
  expect(st).toMatch(new RegExp(`aria-label="${pub.name}: (up|down|degraded|maintenance)"`));

  // Private, unknown and malformed ids all look the same.
  for (const id of [String(priv.id), '999999', 'abc', '0', '1e3', '-1', '1%00']) {
    const r = await page.request.get(`/api/badge/${id}`);
    expect(r.status(), id).toBe(404);
    expect(await r.text(), id).toContain('aria-label="monitor: not found"');
  }
  // A dot-dot segment is resolved by the router before any handler: still a 404, no badge.
  expect((await page.request.get('/api/badge/%2e%2e')).status()).toBe(404);
});

test('incident note: added in Logs, shown on /status, removed again', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'mutates shared demo data');
  const text = `Planned ISP maintenance ${Date.now()}`;
  await page.goto('/logs?tab=incidents');
  const table = page.getByRole('table');
  await expect(table).toBeVisible();
  // First public incident row that has no note yet.
  const add = table.getByRole('button', { name: /^Add note: / }).first();
  const label = (await add.getAttribute('aria-label'))!.replace(/^Add note: /, '');
  await add.click();
  await page.getByRole('textbox', { name: 'Public note', exact: true }).fill(text);
  await page.getByRole('button', { name: 'Save note' }).click();
  await expect(table.getByText(text)).toBeVisible();
  await expectAccessible(page, 'logs with note');

  const xml = await (await page.request.get('/status/rss.xml')).text();
  const shownPublicly = xml.includes(text);
  await page.goto('/status');
  // Only public monitors' incidents (last 14 days) are on /status; the feed agrees with the page.
  await expect(page.getByText(text)).toHaveCount(shownPublicly ? 1 : 0);

  await page.goto('/logs?tab=incidents');
  await page.getByRole('button', { name: `Edit note: ${label}` }).click();
  await page.getByRole('textbox', { name: 'Public note', exact: true }).fill('');
  await page.getByRole('button', { name: 'Save note' }).click();
  await expect(page.getByRole('table').getByText(text)).toHaveCount(0);
});

test('status description set in Settings appears on /status', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'mutates shared demo settings');
  const text = `Monitored by the lab. Report problems in the family chat. ${Date.now()}`;
  await page.goto('/settings');
  await page.getByLabel('Status page description').fill(text);
  await page.getByRole('button', { name: 'Save description' }).click();
  await expect(page.getByText('Status page description saved.')).toBeVisible();
  await page.goto('/status');
  await expect(page.getByText(text)).toBeVisible();
  await page.goto('/settings');
  await page.getByLabel('Status page description').fill('');
  await page.getByRole('button', { name: 'Save description' }).click();
  await expect(page.getByText('Status page description removed.')).toBeVisible();
});

test('monitor detail offers badge Markdown for a public monitor', async ({ page }) => {
  const pub = (await monitorsApi(page)).find((m) => m.isPublic)!;
  await page.goto(`/monitors/${pub.id}`);
  const badges = page.getByRole('region', { name: 'Badges' });
  await expect(badges).toBeVisible();
  await expect(badges.getByRole('img', { name: `${pub.name} uptime, 30 days badge` })).toBeVisible();
  await expect(badges).toContainText(`/api/badge/${pub.id})`);
  await expectNoOverflow(page);
  await expectAccessible(page, 'monitor badges');
});
