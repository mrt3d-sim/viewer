import { defineConfig, devices } from '@playwright/test';

const MOCK_PORT = 5174;

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: [['list']],
  projects: [
    {
      name: 'mock',
      use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${MOCK_PORT}` },
    },
  ],
  webServer: {
    command: `VITE_MOCK_MODE=true pnpm exec vite build && pnpm exec vite preview --strictPort --port ${MOCK_PORT}`,
    url: `http://localhost:${MOCK_PORT}`,
    reuseExistingServer: !process.env['CI'],
    timeout: 180_000,
  },
});
