// Records capture mode (decision 75) to a webm for the README GIF and the web hero.
// Usage: node scripts/capture.ts <viewerUrl> [outDir]; the viewer runs in mock mode (`pnpm dev:mock`).
// Output: <outDir>/capture-<timestamp>.webm (default work/capture, gitignored); convert to GIF in step 7.
import { mkdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const [base = 'http://localhost:5174', outDir = join(import.meta.dirname, '..', 'work', 'capture')] = process.argv.slice(2);
const size = { width: 1280, height: 720 };
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu'] });
const context = await browser.newContext({ viewport: size, deviceScaleFactor: 2, colorScheme: 'light', recordVideo: { dir: outDir, size } });
const page = await context.newPage();
await page.goto(`${base}/?capture=1`);
await page.waitForFunction(() => document.documentElement.dataset['capture'] === 'done', undefined, { timeout: 120_000, polling: 250 });
const video = page.video();
await context.close();
await browser.close();
const target = join(outDir, `capture-${new Date().toISOString().replace(/[:.]/g, '-')}.webm`);
if (video) renameSync(await video.path(), target);
console.log(target);
