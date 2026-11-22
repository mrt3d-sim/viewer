import { readFileSync } from 'node:fs';
import type { Locator } from '@playwright/test';
import { expect, gotoViewer, holdRequests, pixels, test, waitScene } from './helpers';

test.use({ viewport: { width: 1280, height: 800 } });

const markers = JSON.parse(readFileSync(new URL('../src/splash/splash-markers.json', import.meta.url), 'utf8')) as {
  markers: { name: string; start: number; end: number }[];
};
/** Longer than the intro at 30 fps or faster, so a loop segment would be playing by then. */
const PAST_INTRO_MS = (markers.markers.find((m) => m.name === 'intro')!.end / 30) * 1000 + 300;

const frame = (el: Locator) => el.screenshot().then((b) => b.toString('base64'));

test('cold load shows the splash, then the canvas, never a blank page', async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    const blanks: number[] = [];
    Object.assign(window, { __blankFrames: blanks });
    let seen = false;
    const check = () => {
      const splash = document.querySelector('.splash');
      if (splash) seen = true;
      else if (seen && !document.querySelector('.scene-slot canvas')) blanks.push(performance.now());
      requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  });

  await page.goto('/?testHooks=1', { waitUntil: 'commit' });
  await page.waitForTimeout(200);
  const size = page.viewportSize()!;
  const splash = page.locator('.splash');
  expect(await splash.isVisible(), 'splash is up 200 ms after navigation').toBe(true);
  await page.screenshot({ path: testInfo.outputPath('splash-200ms.png') });
  const [bar] = await pixels(page, [{ x: size.width - 12, y: size.height - 6 }], {
    x: 0,
    y: 0,
    width: size.width,
    height: size.height,
  });
  expect(Math.max(...bar!), 'the dark disclaimer bar of the splash is painted').toBeLessThan(90);
  await expect(splash.locator('.splash-progress-text')).toHaveText(/^Memuat stasiun… \d+ %$/);

  await waitScene(page);
  await expect(page.locator('.scene-slot canvas').first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('canvas.png') });
  expect(await page.evaluate(() => (window as unknown as { __blankFrames: number[] }).__blankFrames)).toEqual([]);
});

test('loading screen is gone within 10 s (NFR-03 smoke)', async ({ page }) => {
  const start = Date.now();
  await gotoViewer(page);
  await expect(page.locator('.splash')).toBeVisible();
  await expect(page.locator('.splash')).toHaveCount(0, { timeout: 10_000 });
  const ms = Date.now() - start;
  console.log(`NFR-03 loading screen gone after ${ms} ms`);
  expect(ms).toBeLessThanOrEqual(10_000);
});

test('splash loops while the scene loads', async ({ page }) => {
  const release = await holdRequests(page, '**/assets/manifest.json');
  await gotoViewer(page);
  const canvas = page.locator('.splash-player canvas');
  await expect(canvas).toBeVisible();
  await page.waitForTimeout(PAST_INTRO_MS);
  const before = await frame(canvas);
  await expect.poll(() => frame(canvas), { intervals: [100], timeout: 5000 }).not.toBe(before);
  release();
  await waitScene(page);
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('no loop segment, progress bar visible', async ({ page }, testInfo) => {
    const release = await holdRequests(page, '**/assets/manifest.json');
    const wasm = page.waitForResponse((r) => r.url().endsWith('/dotlottie/dotlottie-player.wasm'));
    await gotoViewer(page);
    expect((await wasm).status()).toBe(200);
    const canvas = page.locator('.splash-player canvas');
    await expect(canvas).toBeVisible();
    await page.waitForTimeout(1000);
    const still = await frame(canvas);
    const until = Date.now() + PAST_INTRO_MS + 1000;
    while (Date.now() < until) {
      expect(await frame(canvas), 'splash frame under reduced motion').toBe(still);
      await page.waitForTimeout(250);
    }
    await expect(page.locator('.splash-progress')).toBeVisible();
    await expect(page.locator('.splash-progress-text')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('splash-reduced.png') });
    release();
    await waitScene(page);
  });
});
