import { defineConfig, devices } from '@playwright/test';
import path from 'node:path';

const DEMO_PORT = 3301;
const FRESH_PORT = 3302;
const STRESS_PORT = 3303;
const root = path.resolve(__dirname);
const standalone = path.join(root, '.next/standalone');
const dataDir = (name: string) => path.join(root, 'test-results', `data-${name}`);

// Servers run in UTC (as in the Docker image); browsers use other zones, so any timestamp that
// is formatted on the server and again on the client shows up as a hydration error.

// WebGL in headless Chromium runs on SwiftShader.
const launchOptions = { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] };

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 2,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  outputDir: 'test-results/artifacts',
  use: { trace: 'retain-on-failure', screenshot: 'only-on-failure', launchOptions },
  projects: [
    {
      name: 'desktop',
      testIgnore: /(setup|stress)\.spec/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, baseURL: `http://localhost:${DEMO_PORT}`, colorScheme: 'dark', timezoneId: 'America/New_York' },
    },
    {
      name: 'mobile',
      testIgnore: /(setup|stress)\.spec/,
      use: { browserName: 'chromium', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, baseURL: `http://localhost:${DEMO_PORT}`, colorScheme: 'light', timezoneId: 'Asia/Kolkata' },
    },
    {
      name: 'stress-desktop',
      testMatch: /stress\.spec/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, baseURL: `http://localhost:${STRESS_PORT}`, colorScheme: 'dark', timezoneId: 'America/New_York' },
    },
    {
      name: 'stress-mobile',
      testMatch: /stress\.spec/,
      use: { browserName: 'chromium', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, baseURL: `http://localhost:${STRESS_PORT}`, colorScheme: 'light', timezoneId: 'Asia/Kolkata' },
    },
    {
      name: 'setup',
      testMatch: /setup\.spec/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, baseURL: `http://localhost:${FRESH_PORT}` },
    },
  ],
  webServer: [
    {
      command: `rm -rf "${dataDir('demo')}" && node --import ./peer.mjs server.js`,
      cwd: standalone,
      url: `http://localhost:${DEMO_PORT}/api/health`,
      env: { PORT: String(DEMO_PORT), HOSTNAME: '127.0.0.1', DEMO_MODE: 'true', DATA_DIR: dataDir('demo'), TZ: 'UTC' },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: `rm -rf "${dataDir('fresh')}" && node --import ./peer.mjs server.js`,
      cwd: standalone,
      url: `http://localhost:${FRESH_PORT}/api/health`,
      env: { PORT: String(FRESH_PORT), HOSTNAME: '127.0.0.1', DATA_DIR: dataDir('fresh'), DOCKER_SOCKET: '/nonexistent/docker.sock', TZ: 'UTC' },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      // Scale data: 60 monitors, 1,200 incidents, 5,000 events (task 33).
      command: `rm -rf "${dataDir('stress')}" && node --import ./peer.mjs server.js`,
      cwd: standalone,
      url: `http://localhost:${STRESS_PORT}/api/health`,
      env: { PORT: String(STRESS_PORT), HOSTNAME: '127.0.0.1', DEMO_MODE: 'true', DEMO_STRESS: 'true', DATA_DIR: dataDir('stress'), TZ: 'UTC' },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
