import type { Page } from '@playwright/test';
import { expect, gotoViewer, openViewer, recordingBetween, serveFixture, test, toSeconds } from './helpers';

test.use({ viewport: { width: 1280, height: 800 } });

const MAX_STEP_M = 0.5;
const LOG_MS = 10_000;

test('HUD clock advances in recording mode', async ({ page }) => {
  await openViewer(page);
  const clock = page.locator('.sign-clock');
  await expect(clock).toHaveText(/^\d\d:\d\d:\d\d$/);
  const first = toSeconds((await clock.textContent())!);
  await expect.poll(async () => toSeconds((await clock.textContent())!), { timeout: 15_000 }).toBeGreaterThan(first);
  await expect(page.locator('.sign-status .status-badge')).toHaveText('Mode rekaman');
});

test('a train moves within 15 s at mockRate=10', async ({ page }) => {
  await openViewer(page, { mockRate: 10 });
  const x = () => page.evaluate(() => window.__viewer?.trainX('TS-11') ?? null);
  await expect.poll(x).not.toBeNull();
  const first = await x();
  await expect.poll(x, { timeout: 15_000 }).not.toBe(first);
});

const EPOCH = Date.parse('2026-01-01T00:00:00Z');

/**
 * Opens the recording on a paused Playwright clock that only the test advances, so the page gets a frame every
 * 16 ms of its time however slow the renderer is. Drawing is skipped: only the x written per frame is tested.
 */
async function openOnFrameClock(page: Page, from: string): Promise<void> {
  await page.clock.install({ time: EPOCH });
  await page.clock.pauseAt(EPOCH + 1000);
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype;
    const draws = ['drawArrays', 'drawArraysInstanced', 'drawElements', 'drawElementsInstanced', 'blitFramebuffer', 'clear'] as const;
    for (const draw of draws) gl[draw] = () => {};
  });
  await gotoViewer(page, { mockRate: 1 });
  await expect
    .poll(
      async () => {
        await page.clock.runFor(200);
        return page.evaluate((t) => {
          const time = window.__viewer?.simTime();
          return window.__viewer?.ready === true && time != null && time >= t;
        }, from);
      },
      { message: `test hooks ready at sim ${from}`, intervals: [20], timeout: 45_000 },
    )
    .toBe(true);
}

async function maxStep(page: Page, id: string): Promise<{ max: number; moved: number; samples: number }> {
  await page.evaluate((t) => window.__viewer!.startFrameLog(t), id);
  await page.clock.runFor(LOG_MS);
  const xs = await page.evaluate(() => window.__viewer!.stopFrameLog());
  let max = 0;
  for (let i = 1; i < xs.length; i++) max = Math.max(max, Math.abs(xs[i]! - xs[i - 1]!));
  return { max, moved: Math.abs((xs.at(-1) ?? 0) - (xs[0] ?? 0)), samples: xs.length };
}

test('approach at mockRate=1 moves at most 0.5 m per frame', async ({ page }) => {
  await openOnFrameClock(page, '06:55:00');
  const r = await maxStep(page, 'TS-11');
  console.log(`VIEW-03 approach: ${JSON.stringify(r)}`);
  expect(r.samples, 'frames in 10 s of page time').toBeGreaterThan(LOG_MS / 20);
  expect(r.moved, 'the train moved while logged').toBeGreaterThan(1);
  expect(r.max).toBeLessThanOrEqual(MAX_STEP_M);
});

test('departure, the fastest movement, moves at most 0.5 m per frame', async ({ page }) => {
  await serveFixture(page, recordingBetween('07:01:00', '07:01:40'));
  await openOnFrameClock(page, '07:01:08');
  const r = await maxStep(page, 'TS-11');
  console.log(`VIEW-03 departure: ${JSON.stringify(r)}`);
  expect(r.samples, 'frames in 10 s of page time').toBeGreaterThan(LOG_MS / 20);
  expect(r.moved, 'the train moved while logged').toBeGreaterThan(1);
  expect(r.max).toBeLessThanOrEqual(MAX_STEP_M);
});

test('no test hooks without the flag', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.sign-clock')).toHaveText(/^\d\d:\d\d:\d\d$/);
  await expect(page.locator('.splash')).toHaveCount(0, { timeout: 30_000 });
  expect(await page.evaluate(() => '__viewer' in window)).toBe(false);
});
