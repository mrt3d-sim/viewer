import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { stationAssets } from './vite-plugins/stationAssets.ts';

export default defineConfig({
  plugins: [
    react(),
    stationAssets({ dir: process.env['ASSETS_DIR'] ?? '../assets/dist', base: '/assets' }),
  ],
  server: { port: 5174, strictPort: true },
  preview: { port: 5174, strictPort: true },
  build: { assetsDir: 'app' },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test-setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'test/**/*.test.ts', 'vite-plugins/**/*.test.ts'],
  },
});
