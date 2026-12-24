import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

/**
 * Inspector fidelity review (`pnpm screenshots docs/capture/inspector.capture.ts`): close-ups of
 * the procedural models into `/tmp/labpal-review/inspector/`: the Raspberry Pi 5 in three-quarter
 * and top views, normal and exploded, and the enclosed devices in X-Ray. Review only.
 * `ONLY=<name>` captures a single shot while iterating; `THEME=light` captures the light theme.
 */
const OUT = '/tmp/labpal-review/inspector';

async function open(page: Page, host: string) {
  await page.goto(`/?device=${host}&inspect=1`);
  await expect(page.getByTestId('stage').locator('canvas')).toBeVisible({ timeout: 30_000 });
  // Close the parts list so the model gets the whole stage.
  const hide = page.getByRole('button', { name: 'Hide parts list' });
  if (await hide.isVisible()) await hide.click();
  await page.waitForTimeout(2500);
}

/** Orbit by dragging across the canvas (dx, dy in pixels), then zoom by `wheel` notches. */
async function orbit(page: Page, dx: number, dy: number, wheel = 0) {
  const box = (await page.getByTestId('stage').locator('canvas').boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(cx + (dx * i) / 12, cy + (dy * i) / 12);
  await page.mouse.up();
  for (let i = 0; i < Math.abs(wheel); i++) {
    await page.mouse.wheel(0, wheel > 0 ? 120 : -120);
    await page.waitForTimeout(40);
  }
  await page.mouse.move(0, 0);
  await page.waitForTimeout(1200);
}

/** Select a part in the parts list (the camera zooms onto it), then hide the list again. */
async function focus(page: Page, host: string, part: RegExp) {
  await page.getByRole('button', { name: 'Parts list', exact: true }).click();
  await page.getByRole('complementary', { name: `${host} parts` }).getByRole('button', { name: part }).click();
  await page.getByRole('button', { name: 'Hide parts list' }).click();
  await page.waitForTimeout(2500);
}

const toggle = async (page: Page, name: string) => {
  await page.getByRole('button', { name, exact: true }).click();
  await page.waitForTimeout(1800);
};

const SHOTS: { name: string; go: (p: Page) => Promise<void> }[] = [
  { name: 'pi5-34', go: (p) => open(p, 'pi-witness') },
  { name: 'pi5-top', go: async (p) => { await open(p, 'pi-witness'); await orbit(p, 0, 260); } },
  { name: 'pi5-close', go: async (p) => { await open(p, 'pi-witness'); await orbit(p, -60, 40, -5); } },
  { name: 'pi5-exploded', go: async (p) => { await open(p, 'pi-witness'); await toggle(p, 'Exploded'); } },
  { name: 'forge-xray', go: (p) => open(p, 'forge') },
  { name: 'forge-gpu', go: async (p) => { await open(p, 'forge'); await focus(p, 'forge', /RTX 4070 SUPER/); } },
  { name: 'forge-gpu-close', go: async (p) => { await open(p, 'forge'); await toggle(p, 'X-Ray'); await focus(p, 'forge', /RTX 4070 SUPER/); await orbit(p, -80, 60, -3); } },
  { name: 'forge-exploded', go: async (p) => { await open(p, 'forge'); await toggle(p, 'X-Ray'); await toggle(p, 'Exploded'); } },
  { name: 'forge-open', go: async (p) => { await open(p, 'forge'); await toggle(p, 'X-Ray'); } },
  { name: 'atlas-xray', go: (p) => open(p, 'atlas') },
  { name: 'tiny-xray', go: (p) => open(p, 'tiny-01') },
  { name: 'vault-xray', go: (p) => open(p, 'vault') },
  { name: 'tiny-dock', go: async (p) => { await open(p, 'tiny-01'); await focus(p, 'tiny-01', /Coral USB Accelerator/); } },
  { name: 'tiny-zigbee', go: async (p) => { await open(p, 'tiny-01'); await focus(p, 'tiny-01', /Sonoff Zigbee/); } },
  { name: 'forge-dock', go: async (p) => { await open(p, 'forge'); await focus(p, 'forge', /Samsung SSD 990 PRO/); } },
  { name: 'atlas-dock', go: async (p) => { await open(p, 'atlas'); await focus(p, 'atlas', /Smart-UPS/); } },
  { name: 'forge-studio', go: async (p) => { await open(p, 'forge'); await toggle(p, 'Studio'); } },
];

test('inspector review', async ({ browser }) => {
  test.setTimeout(600_000);
  mkdirSync(OUT, { recursive: true });
  const only = process.env.ONLY;
  for (const s of SHOTS.filter((x) => !only || only.split(',').includes(x.name))) {
    const theme = process.env.THEME === 'light' ? 'light' : 'dark';
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, colorScheme: theme, timezoneId: 'UTC', reducedMotion: 'reduce' });
    await ctx.addInitScript((t) => localStorage.setItem('labpal-theme', t), theme);
    const page = await ctx.newPage();
    await s.go(page);
    await page.getByTestId('stage').screenshot({ path: path.join(OUT, `${s.name}${theme === 'light' ? '-light' : ''}.png`), animations: 'disabled', caret: 'hide' });
    await ctx.close();
  }
});
