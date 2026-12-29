import { fileURLToPath } from 'node:url';
import { defineConfig, devices, type Project } from '@playwright/test';
import { liveEnv } from './e2e/live-env.ts';
import { resolveE2eDir } from './vite-plugins/e2eDirs.ts';

// Not 5174: that is the viewer somebody works with.
const MOCK_PORT = Number(process.env['PW_MOCK_PORT'] ?? 4175);
const LIVE_PORT = Number(process.env['PW_LIVE_PORT'] ?? 4174);
/** Plays auth and the api's control endpoint for the live build (e2e/fake-auth.ts). */
const AUTH_PORT = Number(process.env['PW_AUTH_PORT'] ?? 4184);
const LIVE_API = process.env['LIVE_API'] === '1';
const PERF = process.env['PERF'] === '1';
if (LIVE_API) liveEnv(process.env);
const baseURL = `http://localhost:${MOCK_PORT}`;
// Build and preview directory of the web server, and Playwright's output directory: an agent points both at fresh paths.
const REPO = fileURLToPath(new URL('.', import.meta.url));
const BUILD_DIR = resolveE2eDir('E2E_BUILD_DIR', process.env['E2E_BUILD_DIR'], 'dist', REPO);
const OUTPUT_DIR = resolveE2eDir('E2E_OUTPUT_DIR', process.env['E2E_OUTPUT_DIR'], './test-results/e2e', REPO);
// Headless Chromium renders with SwiftShader unless told otherwise; NFR-03 and NFR-07 are measured on the GPU.
// Linux CI has no GPU and keeps SwiftShader (placeholder scene).
const gpu = process.platform === 'darwin' ? { launchOptions: { args: ['--use-angle=metal', '--enable-gpu'] } } : {};

const mock: Project = {
  name: 'mock',
  testIgnore: /(history|live|perf|replay|session)\.spec\.ts/,
  use: { ...devices['Desktop Chrome'], ...gpu, baseURL },
};

/** A build without mock mode, against e2e/fake-auth.ts; each test plays the stream itself. */
const live: Project = {
  name: 'live',
  testMatch: /(history|replay|session)\.spec\.ts/,
  use: { ...devices['Desktop Chrome'], ...gpu, baseURL: `http://localhost:${LIVE_PORT}` },
};

/** LIVE_API=1: against apps and services that already run, named in the environment (e2e/live-env.ts). */
const liveApi: Project = {
  name: 'live-api',
  testMatch: /live\.spec\.ts/,
  use: { ...devices['Desktop Chrome'], ...gpu },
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
  outputDir: OUTPUT_DIR,
  // One WebGL page at a time: the specs time frames, loading and incidents.
  workers: 1,
  // Without a graphics card a picture of the street takes a second and more.
  timeout: process.env['CI'] ? 180_000 : 90_000,
  expect: { timeout: 10_000 },
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: [['list']],
  projects: LIVE_API ? [liveApi] : PERF ? [perf] : [mock, live],
  webServer: LIVE_API
    ? []
    : [
        {
          command: `VITE_MOCK_MODE=true pnpm exec vite build --outDir "${BUILD_DIR}" && pnpm exec vite preview --outDir "${BUILD_DIR}" --strictPort --port ${MOCK_PORT}`,
          url: baseURL,
          // Never test against a server this run did not start.
          reuseExistingServer: false,
          timeout: 180_000,
        },
        ...(PERF
          ? []
          : [
              {
                command: `node e2e/fake-auth.ts ${AUTH_PORT} http://localhost:${LIVE_PORT}`,
                url: `http://localhost:${AUTH_PORT}/healthz`,
                reuseExistingServer: false,
              },
              {
                command: `VITE_MOCK_MODE=false VITE_WS_URL= VITE_API_BASE_URL=http://localhost:${AUTH_PORT} VITE_AUTH_URL=http://localhost:${AUTH_PORT} pnpm exec vite build --outDir "${BUILD_DIR}-live" && pnpm exec vite preview --outDir "${BUILD_DIR}-live" --strictPort --port ${LIVE_PORT}`,
                url: `http://localhost:${LIVE_PORT}`,
                reuseExistingServer: false,
                timeout: 180_000,
              },
            ]),
      ],
});
