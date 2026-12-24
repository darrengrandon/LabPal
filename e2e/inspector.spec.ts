import type { Page } from '@playwright/test';
import { expect, expectAccessible, expectNoOverflow, isMobile, test } from './fixtures';

async function openInspector(page: Page, host: string) {
  await page.goto('/');
  await page.getByRole('button', { name: new RegExp(`^${host}`) }).first().click();
  const drawer = page.getByRole('complementary', { name: `${host} details` });
  await expect(drawer).toBeVisible();
  await drawer.getByRole('button', { name: `Inspect ${host} hardware` }).click();
}

const partsDrawer = (page: Page, host: string) => page.getByRole('complementary', { name: `${host} parts` });

async function showParts(page: Page, host: string) {
  const parts = partsDrawer(page, host);
  // Decide from the toggle's state, not the drawer's visibility: the drawer may still be opening
  // (or the viewport default still settling after hydration) when this runs, and a click then
  // would close it. `exact` keeps "Hide parts list" in the drawer from matching too.
  const toggle = page.getByRole('button', { name: 'Parts list', exact: true });
  // The toggle announces its state once the viewport is known (see RackView `viewportKnown`).
  await expect(toggle).toHaveAttribute('aria-expanded', /^(true|false)$/, { timeout: 30_000 });
  await expect(async () => {
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
    await expect(parts).toBeVisible({ timeout: 5000 });
  }).toPass({ timeout: 30_000 });
  // Audit the settled drawer, not a mid-transition blend. Its 220 ms transition can finish late
  // when software GL is busy on the main thread under the full suite, hence the longer wait.
  await expect.poll(() => parts.evaluate((e) => e.getAnimations().length), { timeout: 30_000 }).toBe(0);
  return parts;
}

test('inspect a Raspberry Pi 5: parts list, part specs, Esc back to the rack', async ({ page }, info) => {
  await openInspector(page, 'pi-witness');
  await expect(page.getByRole('button', { name: 'Back to rack' })).toBeFocused();
  await expect(page.getByRole('img', { name: /3D model of pi-witness, Raspberry Pi 5/ })).toBeVisible();
  await expect(page.getByTestId('stage').locator('canvas')).toBeVisible();
  // The device list steps aside while inspecting.
  await expect(page.getByRole('heading', { name: 'Devices' })).toBeHidden();

  const parts = partsDrawer(page, 'pi-witness');
  if (info.project.name === 'mobile') await expect(parts).toBeHidden();
  else await expect(parts).toBeVisible();
  await showParts(page, 'pi-witness');
  await expect(parts).toContainText('Matched model: Raspberry Pi 5');

  const soc = parts.getByRole('button', { name: /BCM2712 SoC/ });
  await soc.click();
  await expect(soc).toHaveAttribute('aria-pressed', 'true');
  await expect(parts.getByRole('heading', { name: 'BCM2712 SoC' })).toBeVisible();
  await expect(parts).toContainText('4× Arm Cortex-A76, 2.4 GHz');
  // Live readings from the host's telemetry, above the published specs.
  const now = parts.getByRole('region', { name: 'BCM2712 SoC, live' });
  await expect(now).toContainText('ARM Cortex-A76');
  await expect(now).toContainText(/Clock\s*\d\.\d\d GHz of 2\.4 GHz/);
  await expect(now).toContainText(/Temperature\s*\d+ °C/);
  await parts.getByRole('button', { name: /40-pin GPIO header/ }).click();
  await expect(parts.getByRole('heading', { name: '40-pin GPIO header' })).toBeVisible();
  await expect(parts).toContainText('I²C, SPI, UART, PWM');
  const pinout = parts.getByRole('table', { name: /40-pin GPIO header pinout/ });
  await expect(pinout.getByRole('row')).toHaveCount(21);
  await expect(pinout.getByRole('row').nth(2)).toContainText(/3\s*GPIO2 SDA\s*4\s*5V/);
  await expectNoOverflow(page);
  await expectAccessible(page, 'inspector parts list');

  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Back to rack' })).toHaveCount(0);
  await expect(page.getByRole('complementary', { name: 'pi-witness details' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Devices' })).toBeVisible();
});

test('clicking the model selects a part', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'pixel picking on the large desktop canvas');
  await openInspector(page, 'atlas');
  const parts = partsDrawer(page, 'atlas');
  await expect(parts).toContainText('Select a part');
  const canvas = page.getByTestId('stage').locator('canvas');
  await page.waitForTimeout(1800); // camera eases in
  const box = (await canvas.boundingBox())!;
  let picked = false;
  for (let y = 0.3; y <= 0.75 && !picked; y += 0.06)
    for (let x = 0.2; x <= 0.8 && !picked; x += 0.06) {
      await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
      picked = (await parts.getByRole('button', { pressed: true }).count()) > 0;
    }
  expect(picked, 'a click on the model selected a part').toBe(true);
  await expect(parts.getByRole('heading', { level: 3 })).toBeVisible();
  await page.getByRole('button', { name: 'Back to rack' }).click();
  await expect(page.getByRole('complementary', { name: 'atlas details' })).toBeVisible();
});

test('deep link opens the inspector; 2D mode lists parts as cards', async ({ page }) => {
  await page.goto('/?device=vault&inspect=1');
  await expect(page.getByRole('button', { name: 'Back to rack' })).toBeVisible();
  const parts = await showParts(page, 'vault');
  await expect(parts).toContainText('Matched model: Synology DS923+');

  await page.getByRole('button', { name: '2D', exact: true }).click();
  const grid = page.getByTestId('stage').getByRole('list', { name: 'Part cards' });
  await expect(grid).toBeVisible();
  await grid.getByRole('button', { name: /Drive bays/ }).click();
  await expect(parts.getByRole('heading', { name: 'Drive bays' })).toBeVisible();
  await expect(parts).toContainText('4 × 3.5″ / 2.5″ SATA');
  await expectNoOverflow(page);
  await expectAccessible(page, 'inspector 2D');
  await page.getByRole('button', { name: 'Back to rack' }).click();
  await expect(page).toHaveURL(/\?device=vault$/);
  await page.getByRole('button', { name: '3D', exact: true }).click();
});

test('Raspberry Pi 5: hovering names a part, clicking the SoC selects it', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'pointer hover on the large desktop canvas');
  await openInspector(page, 'pi-witness');
  const canvas = page.getByTestId('stage').locator('canvas');
  await page.waitForTimeout(1800); // camera eases in
  const caption = page.locator('.stage-caption');
  const box = (await canvas.boundingBox())!;
  // Hover does not move the camera, so sweep the pointer until the caption names the SoC.
  let spot: { x: number; y: number } | null = null;
  for (let y = 0.3; y <= 0.75 && !spot; y += 0.025)
    for (let x = 0.15; x <= 0.85 && !spot; x += 0.025) {
      await page.mouse.move(box.x + box.width * x, box.y + box.height * y);
      if ((await caption.textContent()) === 'BCM2712 SoC') spot = { x: box.x + box.width * x, y: box.y + box.height * y };
    }
  expect(spot, 'the pointer found the SoC').not.toBeNull();
  await page.mouse.click(spot!.x, spot!.y);
  const parts = partsDrawer(page, 'pi-witness');
  await expect(parts.getByRole('button', { name: /BCM2712 SoC/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(parts.getByRole('heading', { name: 'BCM2712 SoC' })).toBeVisible();
  // A click on empty space clears the selection.
  await page.mouse.click(box.x + 8, box.y + box.height - 60);
  await expect(parts.getByText('Select a part')).toBeVisible();
});

test('the inspector renders on demand: no frames while idle', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'one viewport is enough for a render-loop check');
  // Count frames: three.js clears the canvas once per render. Only clears of the canvas itself
  // count: a frame with soft shadows also clears its shadow map, an offscreen framebuffer.
  await page.addInitScript(() => {
    const w = window as unknown as { __frames: number };
    w.__frames = 0;
    for (const proto of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype]) {
      const clear = proto.clear;
      proto.clear = function (this: WebGLRenderingContext, mask: number) {
        if (this.getParameter(this.FRAMEBUFFER_BINDING) === null) w.__frames++;
        return clear.call(this, mask);
      };
    }
  });
  await openInspector(page, 'pi-witness');
  await expect(page.getByTestId('stage').locator('canvas')).toBeVisible();
  const frames = () => page.evaluate(() => (window as unknown as { __frames: number }).__frames);
  // Let the camera ease-in finish, then measure.
  await expect.poll(async () => {
    const a = await frames();
    await page.waitForTimeout(400);
    return (await frames()) - a;
  }, { timeout: 15_000 }).toBe(0);
  const start = await frames();
  await page.waitForTimeout(3000);
  // A telemetry poll (every 5 s) may legitimately redraw once or twice; a running loop is ~180.
  expect((await frames()) - start).toBeLessThanOrEqual(4);
  // Interaction still renders.
  await partsDrawer(page, 'pi-witness').getByRole('button', { name: /BCM2712 SoC/ }).click();
  await expect.poll(frames).toBeGreaterThan(start + 4);
});

test('deep link on a phone: the parts sheet never flashes open', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'phone layout');
  // Record the sheet's visibility on every frame from the first paint.
  await page.addInitScript(() => {
    const w = window as unknown as { __seen: string[] };
    w.__seen = [];
    const t0 = performance.now();
    const tick = () => {
      const d = document.getElementById('parts-drawer');
      if (d) w.__seen.push(getComputedStyle(d).visibility);
      if (performance.now() - t0 < 2500) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.goto('/?device=vault&inspect=1');
  await expect(page.getByRole('button', { name: 'Back to rack' })).toBeVisible();
  await page.waitForTimeout(2600);
  const seen = await page.evaluate(() => (window as unknown as { __seen: string[] }).__seen);
  expect(seen.length).toBeGreaterThan(0);
  expect(seen.filter((v) => v === 'visible')).toEqual([]);
});

test('inspect a tower: the reported graphics card, cooler and memory, and nothing undetected', async ({ page }) => {
  const fonts: string[] = [];
  page.on('response', (r) => {
    if (new URL(r.url()).pathname.startsWith('/fonts/')) fonts.push(`${r.status()} ${new URL(r.url()).pathname}`);
  });
  await openInspector(page, 'forge');
  // Brand lettering: the card's and the CPU's faces load (canvas only); the interface type does not change.
  // (`document.fonts.check` is true for a family with no face at all, so look at the faces.)
  const loaded = () => page.evaluate(() => [...document.fonts].map((f) => ({ family: f.family.replace(/"/g, ''), status: f.status })).filter((f) => f.family.startsWith('LabPal Lettering') && f.status === 'loaded').map((f) => f.family).sort());
  await expect.poll(loaded, { timeout: 15_000 }).toEqual(['LabPal Lettering Chakra Petch', 'LabPal Lettering Michroma']);
  await expect.poll(() => [...fonts].sort()).toEqual(['200 /fonts/chakra-petch-latin-700.woff2', '200 /fonts/michroma-latin-400.woff2']);
  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(/^"IBM Plex Sans"/);
  await expect(page.getByRole('img', { name: /3D model of forge, Tower server/ })).toBeVisible();
  const parts = await showParts(page, 'forge');
  // The Founders Edition card is listed by name; the CPU's integrated graphics adds no card.
  const card = parts.getByRole('button', { name: /NVIDIA GeForce RTX 4070 SUPER Founders Edition/ });
  await expect(card).toHaveCount(1);
  await expect(parts.getByRole('button', { name: /Graphics card/ })).toHaveCount(0);
  await card.click();
  await expect(parts.getByRole('heading', { name: 'NVIDIA GeForce RTX 4070 SUPER Founders Edition' })).toBeVisible();
  for (const t of ['12 GB', 'Flow-through, two fans', '244 mm, 2-slot']) await expect(parts.getByText(t, { exact: true })).toBeVisible();
  await page.goto('/?device=forge&inspect=1');
  const list = await showParts(page, 'forge');
  await list.getByRole('button', { name: /^Processor/ }).click();
  await expect(list.getByText('All-in-one liquid cooler', { exact: true })).toBeVisible();
  await expect(list.getByText('AMD Ryzen 9 7950X 16-Core Processor', { exact: true })).toBeVisible();
  await expectAccessible(page, 'tower inspector');
  await expectNoOverflow(page);
});

test('exploded and thermal views: toggles, readable temperatures, Esc resets them', async ({ page }) => {
  await openInspector(page, 'atlas');
  const exploded = page.getByRole('button', { name: 'Exploded', exact: true });
  const thermal = page.getByRole('button', { name: 'Thermal', exact: true });
  await expect(exploded).toHaveAttribute('aria-pressed', 'false');
  await exploded.click();
  await expect(exploded).toHaveAttribute('aria-pressed', 'true');
  await thermal.click();
  await expect(thermal).toHaveAttribute('aria-pressed', 'true');
  // The tint has a text equivalent: every reading with its value and a band word.
  const legend = page.getByRole('region', { name: 'Temperatures' });
  await expect(legend).toBeVisible();
  await expect(legend).toContainText(/Xeon|CPU|Processor/i);
  await expect(legend).toContainText(/\d+ °C/);
  await expect(legend).toContainText(/Cool|Normal|Warm|Hot/);
  await expect(legend).toContainText('ConnectX-4 Lx');
  // On a phone the readings sit under the model, not over it.
  // (The canvas follows its box through a resize observer, so poll until it has.)
  if (isMobile(test.info().project.name)) {
    const canvas = page.getByTestId('stage').locator('canvas');
    await expect
      .poll(async () => {
        const c = (await canvas.boundingBox())!;
        return (await legend.boundingBox())!.y - (c.y + c.height);
      })
      .toBeGreaterThanOrEqual(-1);
  }
  // A reading selects its part.
  const reading = legend.getByRole('button', { name: /ConnectX-4 Lx/ });
  await reading.click();
  await expect(reading).toHaveAttribute('aria-pressed', 'true');
  await showParts(page, 'atlas');
  await expect(partsDrawer(page, 'atlas').getByRole('heading', { name: /ConnectX-4 Lx/ })).toBeVisible();
  await expectNoOverflow(page);
  await expectAccessible(page, 'inspector thermal view');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('complementary', { name: 'atlas details' })).toBeVisible();
  await page.getByRole('complementary', { name: 'atlas details' }).getByRole('button', { name: 'Inspect atlas hardware' }).click();
  await expect(page.getByRole('button', { name: 'Exploded', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('region', { name: 'Temperatures' })).toHaveCount(0);
});

test('spec sheet export: Markdown and JSON downloads, serials masked unless asked for', async ({ page }) => {
  await page.goto('/?device=vault&inspect=1');
  const parts = await showParts(page, 'vault');
  const sheet = parts.getByRole('region', { name: 'Spec sheet' });
  await sheet.scrollIntoViewIfNeeded();
  const read = async (name: 'Markdown' | 'JSON') => {
    const [dl] = await Promise.all([page.waitForEvent('download'), sheet.getByRole('button', { name }).click()]);
    const stream = await dl.createReadStream();
    let text = '';
    for await (const chunk of stream) text += chunk.toString();
    return { name: dl.suggestedFilename(), text };
  };
  const md = await read('Markdown');
  expect(md.name).toBe('labpal-vault-spec.md');
  expect(md.text).toMatch(/^# vault: Synology DS923\+/);
  expect(md.text).toContain('Serial numbers are masked.');
  expect(md.text).toContain('## Storage');
  const masked = await read('JSON');
  expect(masked.name).toBe('labpal-vault-spec.json');
  const j = JSON.parse(masked.text);
  expect(j).toMatchObject({ schema: 'labpal.specsheet/1', serialsMasked: true, profile: { id: 'synology-ds923plus' } });
  expect(j.storage.drives.length).toBeGreaterThan(0);
  for (const d of j.storage.drives) if (d.serial) expect(d.serial).toMatch(/^•••• ••••/);
  await sheet.getByRole('checkbox', { name: 'Include serial numbers' }).check();
  const full = JSON.parse((await read('JSON')).text);
  expect(full.serialsMasked).toBe(false);
  expect(full.storage.drives.some((d: { serial: string | null }) => d.serial && !d.serial.startsWith('••••'))).toBe(true);
  await expectAccessible(page, 'spec sheet export');
});

test('external peripherals: on the dock, in the parts list with their spec card, and only when reported', async ({ page }) => {
  await openInspector(page, 'tiny-01');
  const parts = await showParts(page, 'tiny-01');
  // The Coral is listed once (as the peripheral, not also as a USB card), the Zigbee stick with its tty.
  await expect(parts.getByRole('button', { name: /Coral USB Accelerator/ })).toHaveCount(1);
  const zigbee = parts.getByRole('button', { name: /Sonoff Zigbee 3\.0 USB Dongle Plus/ });
  await zigbee.click();
  await expect(zigbee).toHaveAttribute('aria-pressed', 'true');
  await expect(parts.getByRole('heading', { name: 'Sonoff Zigbee 3.0 USB Dongle Plus' })).toBeVisible();
  for (const t of ['Zigbee coordinator', '10c4:ea60', 'USB 1.1, 12 Mbit/s', '/dev/ttyUSB0']) await expect(parts.getByText(t, { exact: true })).toBeVisible();
  await expect(parts.getByText('External', { exact: true }).first()).toBeVisible();
  await expectAccessible(page, 'inspector with peripherals');
  await expectNoOverflow(page);

  // An external drive opens its Storage panel, with how it is connected.
  await page.goto('/?device=forge&inspect=1');
  const forge = await showParts(page, 'forge');
  await forge.getByRole('button', { name: /Samsung SSD 990 PRO 1TB/ }).click();
  const connection = forge.getByRole('region', { name: 'Connection' });
  await expect(connection).toContainText('0bda:9210');
  await expect(connection).toContainText('USB 3.2 Gen 2, 10 Gbit/s');
  await expect(forge.getByText('/mnt/scratch').first()).toBeVisible();

  // A host that reports none shows none.
  await page.goto('/?device=pi-witness&inspect=1');
  const pi = await showParts(page, 'pi-witness');
  await expect(pi.getByText(/^External/)).toHaveCount(0);
});

test('studio backdrop: a toggle beside the model views, kept across visits', async ({ page }) => {
  await openInspector(page, 'vault');
  const studio = page.getByRole('button', { name: 'Studio', exact: true });
  await expect(studio).toHaveAttribute('aria-pressed', 'false');
  await studio.click();
  await expect(studio).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/?device=vault&inspect=1');
  await expect(page.getByRole('button', { name: 'Studio', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expectAccessible(page, 'studio backdrop');
});

test('on a phone the Parts list toggle never announces the closed drawer as expanded', async ({ browser, baseURL }) => {
  // The first client render does not know the viewport yet (server snapshot of the phone query);
  // the toggle must not claim "expanded" for the drawer CSS keeps closed on phones.
  const ctx = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { __expanded: string[] }).__expanded = seen;
    new MutationObserver(() => {
      for (const b of document.querySelectorAll('button[aria-controls="parts-drawer"]')) {
        const v = b.getAttribute('aria-expanded') ?? 'unset';
        if (seen.at(-1) !== v) seen.push(v);
      }
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-expanded'] });
  });
  const page = await ctx.newPage();
  await page.goto('/?device=forge&inspect=1');
  const toggle = page.getByRole('button', { name: 'Parts list', exact: true });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(await page.evaluate(() => (window as unknown as { __expanded: string[] }).__expanded)).not.toContain('true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('complementary', { name: 'forge parts' })).toBeVisible();
  await ctx.close();
});
