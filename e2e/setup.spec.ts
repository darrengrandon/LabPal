import fs from 'node:fs';
import path from 'node:path';
import { expect, expectAccessible, expectNoOverflow, test } from './fixtures';

// Runs against a fresh (non-demo) install. Order matters: setup, then the signed-in flows.
test.describe.configure({ mode: 'serial' });

const PASSWORD = 'correct-horse-battery';

test('APIs refuse anonymous access before setup', async ({ request }) => {
  expect((await request.get('/api/monitors')).status()).toBe(401);
  expect((await request.get('/api/files/list')).status()).toBe(401);
  expect((await request.post('/api/ingest', { data: {} })).status()).toBe(401);
  for (const url of ['/api/backup/db', '/api/backup/config', '/api/export/events', '/api/palette']) expect((await request.get(url)).status(), url).toBe(401);
  expect((await request.post('/api/backup/db', { data: 'x' })).status()).toBe(401);
  expect((await request.post('/api/backup/import', { data: {} })).status()).toBe(401);
  expect((await request.get('/api/health')).status()).toBe(200);
});

/** Every session-guarded handler in src/app/api, with sample ids filled in. */
function guardedRoutes(): { method: string; url: string }[] {
  const apiDir = path.resolve(__dirname, '../src/app/api');
  const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : d.name === 'route.ts' ? [path.join(dir, d.name)] : []));
  return walk(apiDir).flatMap((file) => {
    const url = '/api/' + path.relative(apiDir, path.dirname(file)).split(path.sep).join('/').replace('[kind]', 'events').replace(/\[\w+\]/g, '1');
    return fs
      .readFileSync(file, 'utf8')
      .split(/(?=^export )/m)
      .filter((part) => /^export const \w+ = api\(/.test(part) && !/public: true/.test(part))
      .map((part) => ({ method: /^export const (\w+)/.exec(part)![1]!, url }));
  });
}

test('every guarded route refuses anonymous callers, whatever the method', async ({ request }) => {
  const routes = guardedRoutes();
  expect(routes.length).toBeGreaterThan(45);
  for (const { method, url } of routes) {
    const res = await request.fetch(url, { method, data: method === 'GET' ? undefined : {} });
    expect(res.status(), `${method} ${url}`).toBe(401);
  }
});

test('cross-site writes are refused before anything else, even public ones', async ({ request }) => {
  const attempts: Record<string, string>[] = [{ 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }, { origin: 'https://evil.example' }, { origin: 'null' }];
  for (const headers of attempts) {
    for (const url of ['/api/auth/login', '/api/setup', '/api/monitors', '/api/files/op']) {
      const res = await request.post(url, { headers, data: { password: 'x' } });
      expect(res.status(), `${url} ${JSON.stringify(headers)}`).toBe(403);
    }
  }
  // Reads stay embeddable: badge and feed work from anywhere.
  expect((await request.get('/status/rss.xml', { headers: { 'sec-fetch-site': 'cross-site' } })).status()).toBe(200);
});

test('setup wizard: discover, name this machine, set the admin password', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/setup$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Set up LabPal' })).toBeVisible();
  await expect(page.getByText('Not mounted')).toBeVisible();
  await expectAccessible(page, 'setup step 1');
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page.getByLabel('Display name')).not.toHaveValue('');
  await page.getByLabel('Display name').fill('lab-server');
  await page.getByLabel('Hardware type').selectOption('minipc');
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByLabel('Display name')).toHaveValue('lab-server');
  await page.getByRole('button', { name: 'Continue' }).click();

  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Repeat password').fill('something-else');
  await page.getByRole('button', { name: 'Finish setup' }).click();
  await expect(page.getByText(/do not match/i)).toBeVisible();
  await page.getByLabel('Repeat password').fill(PASSWORD);
  await expectAccessible(page, 'setup step 3');
  await page.getByRole('button', { name: 'Finish setup' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Rack' })).toBeVisible();
  await expect(page.getByText('lab-server').first()).toBeVisible({ timeout: 20_000 });
});

test('empty states on a fresh install', async ({ page }) => {
  await login(page);
  await page.goto('/monitors');
  await expect(page.getByText('No monitors yet')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create the first monitor' })).toBeVisible();
  await expectAccessible(page, 'monitors empty');
  await page.getByRole('tab', { name: 'Maintenance' }).click();
  await expect(page.getByText('No maintenance scheduled')).toBeVisible();
  await page.getByRole('tab', { name: 'Alerts' }).click();
  await expect(page.getByText('No alert channels')).toBeVisible();
  await page.goto('/files');
  await expect(page.getByText('This folder is empty')).toBeVisible();
  await page.goto('/docker');
  await expect(page.getByText('Docker is not reachable')).toBeVisible();
  await expectAccessible(page, 'docker unreachable');
  await page.goto('/status');
  await expect(page.getByText('No public monitors')).toBeVisible();
  for (const p of ['/', '/monitors', '/files', '/docker', '/logs', '/settings', '/status']) {
    await page.goto(p);
    await expectNoOverflow(page);
  }
});

test('setup cannot be repeated', async ({ request }) => {
  const res = await request.post('/api/setup', { data: { name: 'x', archetype: 'sbc', password: 'another-password' } });
  expect(res.status()).toBeGreaterThanOrEqual(400);
});

test('sign out, wrong password, sign in, change password', async ({ page, allowHttp }) => {
  allowHttp(400, 401); // wrong current password, wrong login password
  await login(page);
  await page.goto('/settings');
  await page.getByLabel('Current password').fill('wrong-password');
  await page.getByLabel('New password').fill('long-enough-123');
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByText('Current password is wrong').first()).toBeVisible();
  await page.getByLabel('Current password').fill(PASSWORD);
  await page.getByLabel('New password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByText(/Password changed/)).toBeVisible();

  await page.getByRole('region', { name: 'Account' }).getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expectAccessible(page, 'login');
  await page.getByLabel('Password').fill('nope-nope-nope');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText(/wrong|invalid|incorrect/i).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Public status page' })).toHaveAttribute('href', '/status');
  await page.goto('/monitors');
  await expect(page).toHaveURL(/\/login/);
});

test('restore from a snapshot brings back the earlier state and keeps the session', async ({ page, allowHttp }) => {
  allowHttp(400); // the garbage file below
  await login(page);
  const snap = await page.request.get('/api/backup/db');
  expect(snap.status()).toBe(200);
  const buffer = await snap.body();

  // A monitor created after the snapshot disappears on restore.
  const created = await page.request.post('/api/monitors', { data: { name: 'after-snapshot', type: 'tcp', config: { host: '127.0.0.1', port: 9 }, enabled: false } });
  expect(created.status()).toBe(201);

  await page.goto('/settings');
  const section = page.getByRole('region', { name: 'Backup and export' });
  const input = section.getByLabel('Snapshot file to restore');

  await input.setInputFiles({ name: 'garbage.db', mimeType: 'application/octet-stream', buffer: Buffer.from('definitely not sqlite') });
  await page.getByRole('dialog', { name: 'Restore from snapshot' }).getByRole('button', { name: 'Restore' }).click();
  await expect(section.getByRole('alert')).toHaveText(/Not a SQLite database file/);

  await input.setInputFiles({ name: 'labpal.db', mimeType: 'application/octet-stream', buffer });
  const dlg = page.getByRole('dialog', { name: 'Restore from snapshot' });
  await expect(dlg.getByText('labpal.db')).toBeVisible();
  await expectAccessible(page, 'restore confirm');
  await dlg.getByRole('button', { name: 'Restore' }).click();
  await expect(section.getByText(/Restored from labpal\.db/)).toBeVisible({ timeout: 20_000 });
  await section.getByRole('button', { name: 'Reload LabPal' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Rack' })).toBeVisible();

  const list = await (await page.request.get('/api/monitors')).json();
  expect(list.monitors.map((m: { name: string }) => m.name)).not.toContain('after-snapshot');
  const events = await (await page.request.get('/api/events?source=system')).json();
  expect(events.events[0].message).toMatch(/Database restored from a snapshot/);
});

test('ingest: oversized bodies are refused while streaming; a wrong token is not told apart by length', async ({ page }) => {
  await login(page);
  const token = ((await (await page.request.get('/api/settings')).json()) as { ingestToken: string }).ingestToken;
  const big = await page.request.post('/api/ingest', { headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, data: JSON.stringify({ hostId: 'x', pad: 'a'.repeat(1024 * 1024 + 10) }) });
  expect(big.status()).toBe(413);
  for (const wrong of ['x', token.slice(1), token + 'x']) {
    expect((await page.request.post('/api/ingest', { headers: { authorization: `Bearer ${wrong}` }, data: {} })).status()).toBe(401);
  }
});

test('sign-out lands on a complete login page: a title in every frame, no cached pages behind it', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __titles: string[] };
    w.__titles = [];
    const tick = () => {
      w.__titles.push(`${location.pathname}|${document.querySelector('title')?.textContent ?? ''}`);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  for (const from of ['/settings', '/']) {
    await login(page);
    await page.goto(from);
    // Settings has its own button; elsewhere it is the sidebar's (the only one on the page).
    await (from === '/settings' ? page.getByRole('region', { name: 'Account' }).getByRole('button', { name: 'Sign out' }) : page.getByRole('button', { name: 'Sign out' })).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
    const titles = await page.evaluate(() => (window as unknown as { __titles: string[] }).__titles);
    expect(titles.filter((t) => t.endsWith('|')), from).toEqual([]);
    // Back does not bring the signed-in page back from the client cache.
    await page.goBack();
    await page.waitForLoadState();
    await expect(page.getByRole('heading', { level: 1, name: /^(Rack|Settings)$/ })).toHaveCount(0);
    if (page.url() !== 'about:blank') await expect(page).toHaveURL(/\/login/);
  }
});

test('the session cookie is HttpOnly, SameSite=Lax, path-wide, with a 30-day lifetime', async ({ request }) => {
  const res = await request.post('/api/auth/login', { data: { password: PASSWORD } });
  expect(res.status()).toBe(200);
  const cookie = res.headersArray().find((h) => h.name.toLowerCase() === 'set-cookie' && h.value.startsWith('labpal_session='))!.value;
  expect(cookie).toMatch(/; HttpOnly/i);
  expect(cookie).toMatch(/; SameSite=lax/i);
  expect(cookie).toMatch(/; Path=\//);
  expect(cookie).toMatch(/; Max-Age=2592000/);
  expect(cookie).not.toMatch(/; Secure/i); // plain http in tests; Secure over https (unit-tested)
});

// Last: it locks this client out of signing in.
test('sign-in lockout: rotating X-Forwarded-For does not reset it; Retry-After is sent', async ({ request }) => {
  let status = 0;
  for (let i = 0; i < 8; i++) {
    const res = await request.post('/api/auth/login', { headers: { 'x-forwarded-for': `203.0.113.${i}`, 'x-real-ip': `198.51.100.${i}`, 'x-labpal-peer': `192.0.2.${i}` }, data: { password: `wrong-${i}` } });
    status = res.status();
    if (status === 429) break;
    expect(status).toBe(401);
  }
  const locked = await request.post('/api/auth/login', { headers: { 'x-forwarded-for': '198.18.0.1', 'x-labpal-peer': '198.18.0.2' }, data: { password: PASSWORD } });
  expect(locked.status()).toBe(429);
  expect(Number(locked.headers()['retry-after'])).toBeGreaterThan(0);
  expect((await locked.json()).error).toMatch(/^Too many attempts\. Try again in \d+ (s|min)\.$/);
});

async function login(page: import('@playwright/test').Page) {
  await page.goto('/login');
  if (!/\/login/.test(page.url())) return;
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Rack' })).toBeVisible();
}
