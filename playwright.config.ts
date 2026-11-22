import { defineConfig, devices, type Project } from '@playwright/test';

const MOCK_PORT = 5174;
const LIVE_API = process.env['LIVE_API'] === '1';
const PERF = process.env['PERF'] === '1';
const baseURL = `http://localhost:${MOCK_PORT}`;
// Headless Chromium renders with SwiftShader unless told otherwise; NFR-03 and NFR-07 are measured on the GPU.
// Linux CI has no GPU and keeps SwiftShader (placeholder scene).
const gpu = process.platform === 'darwin' ? { launchOptions: { args: ['--use-angle=metal', '--enable-gpu'] } } : {};

const mock: Project = {
  name: 'mock',
  testIgnore: /(live|perf)\.spec\.ts/,
  use: { ...devices['Desktop Chrome'], ...gpu, baseURL },
};

/** LIVE_API=1: against the compose viewer (5174) and dashboard (5173), both already running. */
const liveApi: Project = {
  name: 'live-api',
  testMatch: /live\.spec\.ts/,
  use: { ...devices['Desktop Chrome'], ...gpu, baseURL },
};

/** PERF=1: opens a Chrome window. */
const perf: Project = {
  name: 'perf',
  testMatch: /perf\.spec\.ts/,
  use: {
    ...devices['Desktop Chrome'],
    baseURL,
    channel: 'chrome',
    headless: false,
    launchOptions: { args: ['--ignore-gpu-blocklist', '--enable-gpu-rasterization'] },
  },
};

export default defineConfig({
  testDir: './e2e',
  // Emptied at the start of every run: never test-results itself, which keeps reviewed screenshots.
  outputDir: './test-results/e2e',
  // One WebGL page at a time: the specs time frames, loading and incidents.
  workers: 1,
  // CI renders on two CPU cores. The limits under test (10 s, 2 s, 0.5 m) are asserted in the specs.
  timeout: process.env['CI'] ? 180_000 : 90_000,
  expect: { timeout: 10_000 },
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: [['list']],
  projects: LIVE_API ? [liveApi] : PERF ? [perf] : [mock],
  webServer: LIVE_API
    ? []
    : {
        command: `VITE_MOCK_MODE=true pnpm exec vite build && pnpm exec vite preview --strictPort --port ${MOCK_PORT}`,
        url: baseURL,
        // Never test against a server this run did not start.
        reuseExistingServer: false,
        timeout: 180_000,
      },
});
