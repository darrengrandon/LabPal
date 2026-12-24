import { defineConfig } from '@playwright/test';
import path from 'node:path';

/**
 * README screenshots (`pnpm screenshots`): the standalone build in DEMO_MODE, captured at the
 * README's sizes into `/tmp/labpal-review/` for review; `SAVE=1` also writes the finals to
 * `docs/screenshots/`. Not part of ./check.sh.
 */
const PORT = 3309;
const root = path.resolve(__dirname);
const data = path.join(root, 'test-results', 'data-screenshots');

export default defineConfig({
  testDir: './docs/capture',
  testMatch: /\.capture\.ts$/,
  timeout: 120_000,
  workers: 1,
  reporter: [['list']],
  outputDir: 'test-results/capture',
  use: { baseURL: `http://localhost:${PORT}`, launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] } },
  webServer: {
    command: `rm -rf "${data}" && node --import ./peer.mjs server.js`,
    cwd: path.join(root, '.next/standalone'),
    url: `http://localhost:${PORT}/api/health`,
    env: { PORT: String(PORT), HOSTNAME: '127.0.0.1', DEMO_MODE: 'true', DATA_DIR: data, TZ: 'UTC' },
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
