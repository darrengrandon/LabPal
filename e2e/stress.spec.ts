import { expect, expectAccessible, expectNoOverflow, test } from './fixtures';

// Runs against the scale instance (DEMO_STRESS): 60 monitors, 1,200 incidents, 5,000 events.

test('monitor list with 60 monitors: all listed, fits, accessible, quick', async ({ page }) => {
  const t = Date.now();
  await page.goto('/monitors');
  const list = page.getByRole('region', { name: 'Monitor list' }).getByRole('list').first();
  await expect(list.getByRole('listitem')).toHaveCount(60);
  expect(Date.now() - t, 'time to a full list').toBeLessThan(10_000);
  await expectNoOverflow(page);
  await expectAccessible(page, 'monitors at scale');
});

test('status page with 30+ public monitors fits and is accessible', async ({ page }) => {
  await page.goto('/status');
  await expect(page.getByRole('img', { name: /daily uptime, last 30 days/ }).first()).toBeVisible();
  expect(await page.getByRole('img', { name: /daily uptime, last 30 days/ }).count()).toBeGreaterThanOrEqual(30);
  await expectNoOverflow(page);
  await expectAccessible(page, 'status at scale');
});

test('API pagination walks every page of events and incidents: each row once, newest first', async ({ request }) => {
  for (const [path, field, ts, total] of [
    ['/api/events', 'events', 'ts', 5000],
    ['/api/incidents', 'incidents', 'startedAt', 1200],
  ] as const) {
    const seen = new Set<number>();
    let prev: { ts: number; id: number } | null = null;
    let next: string | null = null;
    let pages = 0;
    do {
      const res = await request.get(`${path}?limit=250${next ? `&before=${encodeURIComponent(next)}` : ''}`);
      expect(res.status()).toBe(200);
      const body = (await res.json()) as Record<string, { id: number; [k: string]: unknown }[]> & { next: string | null };
      for (const r of body[field]!) {
        expect(seen.has(r.id), `${path} duplicate ${r.id}`).toBe(false);
        seen.add(r.id);
        const cur = { ts: r[ts] as number, id: r.id };
        if (prev) expect(prev.ts > cur.ts || (prev.ts === cur.ts && prev.id > cur.id), `${path} order`).toBe(true);
        prev = cur;
      }
      next = body.next;
      pages++;
    } while (next && pages < 100);
    // Live demo activity may add a few rows while walking; never fewer than seeded.
    expect(seen.size, path).toBeGreaterThanOrEqual(total);
  }
  expect((await request.get('/api/events?before=garbage')).status()).toBe(400);
  expect((await request.get('/api/incidents?limit=0')).status()).toBe(400);
});

test('Logs: "Show older" walks every incident page to the end; fits and is accessible', async ({ page }) => {
  await page.goto('/logs?tab=incidents');
  const table = page.getByRole('table');
  await expect(table.getByRole('row')).toHaveCount(101); // header + first page
  const more = page.getByRole('button', { name: 'Show older incidents' });
  let clicks = 0;
  while (await more.isVisible()) {
    const before = await table.getByRole('row').count();
    await more.click();
    await expect.poll(() => table.getByRole('row').count()).toBeGreaterThan(before);
    clicks++;
    if (clicks === 1) {
      await expectNoOverflow(page);
      await expectAccessible(page, 'incidents, page 2');
    }
    expect(clicks).toBeLessThan(20);
  }
  expect(clicks).toBeGreaterThanOrEqual(11);
  await expect(page.getByText(/^[\d,]+ incidents shown, no older incidents$/)).toBeVisible();
  const rows = (await table.getByRole('row').count()) - 1;
  expect(rows).toBeGreaterThanOrEqual(1200);
  await expectNoOverflow(page);
});

test('Logs: events page through with a filter; the filter resets the pages', async ({ page }) => {
  await page.goto('/logs');
  const table = page.getByRole('table');
  await expect(table.getByRole('row')).toHaveCount(101);
  await page.getByRole('button', { name: 'Show older events' }).click();
  await expect(table.getByRole('row')).toHaveCount(201);
  await expect(page.getByText('200 events shown')).toBeVisible();
  await page.getByLabel('Level').selectOption('error');
  await expect(table.getByRole('row')).toHaveCount(101);
  await expect(table.getByRole('row').filter({ hasText: /Info|Warning/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Show older events' }).click();
  await expect(table.getByRole('row')).toHaveCount(201);
  await expect(table.getByRole('row').filter({ hasText: /Info|Warning/ })).toHaveCount(0);
  await expectNoOverflow(page);
  await expectAccessible(page, 'events, filtered, page 2');
});
