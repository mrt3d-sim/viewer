import { existsSync } from 'node:fs';
import type { Locator } from '@playwright/test';
import { PRESETS } from '../src/camera/presets';
import { ASSETS_MANIFEST, expect, gotoViewer, holdRequests, MOBILE_VIEWPORT, pixels, pixelsOf, test, waitHooks, waitOpen, waitScene, type Point } from './helpers';

test.use({ viewport: { width: 1280, height: 800 } });

/** The mark is drawn (app.css, `.splash-mark`); from here on only the dot runs along the track. */
const DRAWN_MS = 2400;

const frame = (el: Locator) => el.screenshot().then((b) => b.toString('base64'));

test('cold load paints the splash 200 ms after commit, then the scene, with no unmounted gap', async ({ page }, testInfo) => {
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

  // Without a station (CI) the screen would be gone before a slow renderer has taken the picture.
  const release = await holdRequests(page, '**/assets/manifest.json');
  await page.goto('/?testHooks=1', { waitUntil: 'commit' });
  await page.waitForTimeout(200);
  const size = page.viewportSize()!;
  const splash = page.locator('.splash');
  expect(await splash.isVisible(), 'splash is up 200 ms after navigation').toBe(true);
  await page.locator('.splash-progress-text [role="status"]').waitFor();
  const boxes = await page.evaluate(() => {
    const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect().toJSON() as DOMRect;
    const words = document.querySelector('.splash-progress-text')!.textContent;
    return { words, text: rect('.splash-progress-text'), track: rect('.splash-progress') };
  });
  // One screenshot, decoded once the scene is up: on a slow renderer decoding would outlast the splash.
  const shot = await page.screenshot({ path: testInfo.outputPath('splash-200ms.png'), scale: 'css' });
  release();
  expect(boxes.words).toMatch(/^Mengunduh .+… \d+ %$/);
  await waitScene(page);
  const stage = [
    { x: 24, y: 120 },
    { x: size.width - 24, y: 120 },
  ];
  const text: Point[] = [];
  for (let x = Math.ceil(boxes.text.x); x < boxes.text.x + boxes.text.width; x += 2) {
    for (let y = Math.ceil(boxes.text.y); y < boxes.text.y + boxes.text.height; y += 2) text.push({ x, y });
  }
  const track: Point[] = [];
  for (let y = Math.floor(boxes.track.y); y < boxes.track.y + boxes.track.height; y++) {
    track.push({ x: Math.round(boxes.track.x + boxes.track.width - 8), y });
  }
  const bar = { x: size.width - 12, y: size.height - 6 };
  const painted = await pixelsOf(page, shot, [...stage, bar, ...track, ...text], { x: 0, y: 0, ...size });
  for (const rgb of painted.slice(0, 2)) expect(Math.min(...rgb), 'light --page splash stage (#FFFFFF)').toBeGreaterThan(250);
  expect(Math.max(...painted[2]!), 'the disclaimer bar stands out from the stage (#E6EBE9)').toBeLessThan(240);
  const trackColours = painted.slice(3, 3 + track.length);
  expect(trackColours.some((rgb) => Math.min(...rgb) < 240), 'progress track painted on the stage').toBe(true);
  const textColours = painted.slice(3 + track.length);
  expect(textColours.some((rgb) => Math.min(...rgb) < 180), 'progress text painted on the stage').toBe(true);

  await expect(page.locator('.scene-slot canvas').first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('canvas.png') });
  const scene: Point[] = [];
  for (let x = 40; x < size.width; x += 80) for (let y = 130; y < size.height - 100; y += 40) scene.push({ x, y });
  const drawn = await pixels(page, scene, { x: 0, y: 0, ...size });
  // The cutaway clears to the dark --bg (#101514); the station is much lighter.
  expect(drawn.filter((rgb) => Math.max(...rgb) > 100).length, 'station painted after the splash').toBeGreaterThan(5);
  expect(await page.evaluate(() => (window as unknown as { __blankFrames: number[] }).__blankFrames)).toEqual([]);
});

for (const [name, setup] of [
  ['stored dark, OS light', { colorScheme: 'light', stored: 'dark' }],
  ['system, OS dark', { colorScheme: 'dark', stored: null }],
] as const) {
  test(`dark theme from the first paint, dark splash on dark --bg (${name}, decision 103)`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: setup.colorScheme });
    if (setup.stored) await page.addInitScript((t) => localStorage.setItem('theme', t), setup.stored);
    const release = await holdRequests(page, '**/assets/manifest.json');
    // At DOMContentLoaded the stylesheet is in: the inline head script (stored) or tokens.css (system) gives the ground.
    await page.goto('/?testHooks=1', { waitUntil: 'domcontentloaded' });
    const first = await page.evaluate(() => ({
      theme: document.documentElement.dataset['theme'] ?? null,
      bg: getComputedStyle(document.body).backgroundColor,
    }));
    expect(first.theme).toBe(setup.stored);
    expect(first.bg).toBe('rgb(16, 21, 20)');
    await expect(page.locator('.splash')).toHaveCSS('background-color', 'rgb(16, 21, 20)');
    await expect(page.locator('.mark-train'), '--text of the dark theme').toHaveCSS('fill', 'rgb(229, 236, 233)');
    release();
    await waitScene(page);
  });
}

const NFR03_LIMIT_MS = 10_000;
const CI = !!process.env['CI'];

// Shared CI runners are slower than the target machine, so there the number is only logged (owner decision 3X).
test(`loading screen is gone (NFR-03 smoke, ${CI ? 'log only (CI), must finish within the test timeout' : 'at most 10 s'})`, async ({ page }) => {
  const start = Date.now();
  await gotoViewer(page);
  await expect(page.locator('.splash')).toBeVisible();
  await expect(page.locator('.splash')).toHaveCount(0, { timeout: CI ? 60_000 : NFR03_LIMIT_MS });
  const ms = Date.now() - start;
  console.log(`NFR-03 loading screen gone after ${ms} ms (limit ${NFR03_LIMIT_MS} ms, ${CI ? 'log only (CI)' : 'hard limit'})`);
  if (!CI) expect(ms).toBeLessThanOrEqual(NFR03_LIMIT_MS);
});

test('the station is drawn from every view under the loading screen, so that the first flight does not stop', async ({ page }) => {
  test.skip(!existsSync(ASSETS_MANIFEST), 'no assets manifest: placeholder scene');
  // By the place of the camera, in whole metres: the most draws in one frame. With the station hidden there are next to none.
  await page.addInitScript(() => {
    const most: Record<string, number> = {};
    Object.assign(window, { __most: most });
    let draws = 0;
    const { drawElements } = WebGL2RenderingContext.prototype;
    WebGL2RenderingContext.prototype.drawElements = function (...args) {
      if (window.__viewer && document.querySelector('.splash')) {
        const eye = window.__viewer.camera().eye.map(Math.round).join();
        most[eye] = Math.max(most[eye] ?? 0, ++draws);
      }
      drawElements.apply(this, args);
    };
    const next = () => {
      draws = 0;
      requestAnimationFrame(next);
    };
    requestAnimationFrame(next);
  });
  await gotoViewer(page);
  await waitOpen(page);
  const most = await page.evaluate(() => (window as unknown as { __most: Record<string, number> }).__most);
  const views = ['concourse', 'platform', 'floor-concourse', 'floor-platform', 'overview'] as const;
  const at = (view: (typeof views)[number]) => most[PRESETS[view].eye.map(Math.round).join()] ?? 0;
  expect(views.filter((view) => at(view) < 50)).toEqual([]);
});

test('the drawing shows with the first paint, goes on when the app takes over, and its dot runs while the scene loads', async ({ page }) => {
  // So narrow that the bar of the app is higher than the empty one of index.html.
  await page.setViewportSize({ width: 320, height: 640 });
  // The drawing at each picture: whose it is, when it began to move and how high it stands.
  await page.addInitScript(() => {
    const seen: { app: boolean; at: number; top: number }[] = [];
    Object.assign(window, { __drawing: seen });
    const look = () => {
      const mark = document.querySelector('.splash-mark');
      // Without a start time it waits for its first picture.
      const at = mark?.getAnimations({ subtree: true })[0]?.startTime;
      if (typeof at === 'number') seen.push({ app: document.querySelector('.splash [role="status"]') !== null, at, top: mark!.getBoundingClientRect().top });
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  const asked: string[] = [];
  page.on('request', (r) => void asked.push(r.url()));
  const release = await holdRequests(page, '**/assets/manifest.json');
  await gotoViewer(page, { world: 1 });
  await page.locator('.splash-progress-text [role="status"]').waitFor();
  await page.waitForTimeout(200);
  const seen = await page.evaluate(() => (window as unknown as { __drawing: { app: boolean; at: number; top: number }[] }).__drawing);
  const [before, after] = [seen.filter((s) => !s.app), seen.filter((s) => s.app)];
  expect(before.length, 'drawn before React').toBeGreaterThan(0);
  expect(after.length).toBeGreaterThan(0);
  expect(Math.abs(after.at(-1)!.at - before[0]!.at), 'the app goes on where index.html stands (ms)').toBeLessThan(40);
  expect(after.at(-1)!.top, 'and at the same place').toBe(before[0]!.top);

  // A small phone held sideways.
  await page.setViewportSize({ width: 667, height: 290 });
  const edges = await page.evaluate(() => ['.splash-progress', '.disclaimer-bar'].map((part) => document.querySelector(part)!.getBoundingClientRect()).map(({ top, bottom }) => ({ top, bottom })));
  expect(edges[0]!.bottom, 'the bar of the progress ends above the disclaimer').toBeLessThanOrEqual(edges[1]!.top);

  await page.waitForTimeout(DRAWN_MS);
  const mark = page.locator('.splash-mark');
  const first = await frame(mark);
  await expect.poll(() => frame(mark), { intervals: [100], timeout: 5000 }).not.toBe(first);
  expect(asked.filter((url) => /lottie|\.wasm/.test(url) && !url.includes('basis'))).toEqual([]);
  release();
  await waitScene(page);
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('the drawing is whole and at rest, progress bar visible', async ({ page }, testInfo) => {
    const release = await holdRequests(page, '**/assets/manifest.json');
    await gotoViewer(page);
    const mark = page.locator('.splash-mark');
    await expect(mark).toBeVisible();
    await page.locator('.splash-progress-text [role="status"]').waitFor();
    expect(await mark.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
    // One point of each part, in the units of the drawing: 480 on 200 px.
    const points = [['word', 45, 170], ['bar', 240, 216], ['sim', 370, 180], ['track', 60, 398], ['train', 240, 350]] as const;
    const missing = await mark.evaluate((el, all) => {
      const { x, y } = el.getBoundingClientRect();
      return all.filter(([part, u, v]) => !document.elementsFromPoint(x + u / 2.4, y + v / 2.4).some((e) => e.matches(`.mark-${part} :is(path, rect)`)));
    }, points);
    expect(missing).toEqual([]);
    await expect(page.locator('.mark-dot')).toHaveCSS('opacity', '0');
    await expect(page.locator('.splash-progress')).toBeVisible();
    await expect(page.locator('.splash-progress-text')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('splash-reduced.png') });
    release();
    await waitScene(page);
  });
});

/** Needs the station of ../assets, which CI's checkout does not have. */
test.describe('station files', () => {
  test.skip(!existsSync(ASSETS_MANIFEST), 'no assets manifest: placeholder scene');
  const HASHED = /\/assets\/h\//;

  test('a reload takes the station from storage, not from the server', async ({ page }) => {
    await gotoViewer(page);
    await waitScene(page);
    const asked: string[] = [];
    page.on('request', (r) => void (HASHED.test(r.url()) && asked.push(r.url())));
    await page.reload();
    await waitScene(page);
    expect(asked).toEqual([]);
  });

  test('the streets are asked for before the station, so that their shapes are made while its files come', async ({ page }) => {
    const asked: string[] = [];
    page.on('request', (r) => void asked.push(r.url()));
    await gotoViewer(page);
    await waitOpen(page);
    const streets = asked.findIndex((url) => /\/World-[^/]*\.js$/.test(url));
    expect(streets).toBeGreaterThan(-1);
    expect(streets).toBeLessThan(asked.findIndex((url) => HASHED.test(url)));
  });

  for (const { late, name } of [
    { late: 0, name: 'before the station' },
    { late: 2500, name: 'after the station' },
  ]) {
    test(`the streets come ${name}: every picture that people see has the finished ones, on a slow phone too`, async ({ page }) => {
      await page.setViewportSize(MOBILE_VIEWPORT);
      await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 4 });
      await page.route(/\/World-[^/]*\.js$/, async (r) => {
        await new Promise((go) => setTimeout(go, late));
        await r.continue();
      });
      await page.addInitScript(() => {
        const seen: { finished: boolean; plain: boolean }[] = [];
        Object.assign(window, { __streets: seen });
        const look = () => {
          // From the picture in which the loading screen begins to go.
          if (window.__viewer && !document.querySelector('.splash:not([data-leaving])')) seen.push(window.__viewer.streets());
          requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      });
      await gotoViewer(page);
      await waitOpen(page);
      await page.waitForTimeout(1000);
      const seen = await page.evaluate(() => (window as unknown as { __streets: { finished: boolean; plain: boolean }[] }).__streets);
      expect(seen.length).toBeGreaterThan(10);
      expect(seen.filter((s) => !s.finished || s.plain)).toEqual([]);
    });
  }

  test('a failed download says so on the loading screen, and "Coba lagi" opens the scene', async ({ page }, testInfo) => {
    await page.route('**/assets/h/shell*', (r) => r.abort());
    await gotoViewer(page);
    const splash = page.locator('.splash');
    await expect(splash.getByRole('alert')).toContainText('Stasiun 3D belum bisa dimuat');
    await expect(splash.getByRole('progressbar')).toHaveCount(0);
    await expect(splash.locator('.disclaimer-bar')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('load-failed.png') });
    await page.unroute('**/assets/h/shell*');
    await splash.getByRole('button', { name: 'Coba lagi' }).click();
    await waitScene(page);
  });

  test.describe('phone', () => {
    test.use({ viewport: MOBILE_VIEWPORT });

    test('starts with the small models; LOD 0 of an object comes when the camera is close to it', async ({ page }, testInfo) => {
      const asked: string[] = [];
      page.on('request', (r) => void (HASHED.test(r.url()) && asked.push(r.url())));
      const close = () => asked.filter((url) => /(crowd-[a-z-]+|bench|tvm|booth|bin|planter|cabinet)\.lod0\./.test(url));
      await gotoViewer(page);
      await waitScene(page);
      expect(close(), 'at the entrance').toEqual([]);
      expect(asked.filter((url) => url.includes('/tvm.lod1.'))).toHaveLength(1);
      await page.evaluate(() => window.__viewer!.preset('benches'));
      await expect.poll(() => close().some((url) => url.includes('platform-bench'))).toBe(true);
      expect(close().filter((url) => url.includes('/tvm.')), 'the ticket machines are a floor up').toEqual([]);
      await page.waitForTimeout(3000);
      await page.screenshot({ path: testInfo.outputPath('phone-benches.png') });
    });
  });

  test('people that do not come leave the scene open, with a notice and a retry', async ({ page }, testInfo) => {
    await page.route('**/assets/h/crowd-*', (r) => r.abort());
    await gotoViewer(page);
    await waitOpen(page);
    const chip = page.locator('.late-chip');
    await expect(chip).toContainText('Sebagian isi stasiun gagal dimuat.');
    await page.screenshot({ path: testInfo.outputPath('late-failed.png') });
    await page.unroute('**/assets/h/crowd-*');
    await chip.getByRole('button', { name: 'Coba lagi' }).click();
    await waitHooks(page);
    await expect(chip).toHaveCount(0);
  });
});
