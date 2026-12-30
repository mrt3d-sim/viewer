import type { Page } from '@playwright/test';
import { PRESETS } from '../src/camera/presets';
import { RAIL_Y, TRACK_Z } from '../src/scene/layout';
import { CLIP_X } from '../src/trains/trackMath';
import {
  distance,
  expect,
  gotoViewer,
  installDrawSwitch,
  LANDED_PX,
  LANDMARK,
  landmarkAt,
  openViewer,
  pickView,
  project,
  recordingBetween,
  screenPointInView,
  serveFixture,
  simTime,
  test,
  toSeconds,
  type PillPreset,
} from './helpers';

test.use({ viewport: { width: 1280, height: 800 } });

const MAX_STEP_M = 0.5;

test('HUD clock advances in recording mode', async ({ page }) => {
  await openViewer(page);
  const clock = page.locator('.clock-sim');
  await expect(clock).toHaveText(/^\d\d\.\d\d\.\d\d WIB$/);
  const shown = async () => toSeconds((await clock.textContent())!.replace(' WIB', '').replaceAll('.', ':'));
  const first = await shown();
  await expect.poll(shown, { timeout: 15_000 }).toBeGreaterThan(first);
  await expect(page.locator('.mode-label')).toHaveText('Rekaman');
});

test('a train moves within 15 s at mockRate=10', async ({ page }) => {
  // TS-11 stands at the platform until 07:01:10.
  await serveFixture(page, recordingBetween('06:59:30', '07:02:00'));
  await openViewer(page, { mockRate: 10 });
  const x = () => page.evaluate(() => window.__viewer?.trainX('TS-11') ?? null);
  await expect.poll(x).not.toBeNull();
  const first = await x();
  await expect.poll(x, { timeout: 15_000 }).not.toBe(first);
});

const EPOCH = Date.parse('2026-01-01T00:00:00Z');
/** Page time between two projection checks: ten 16 ms frames. */
const CHECK_MS = 160;
/** The trains of the slices run on track 2; their pick point is the middle of the 3.7 m high hit box on the rail. */
const PICK_Y = RAIL_Y + 3.7 / 2;

interface Slice {
  name: string;
  preset: PillPreset;
  train: string;
  from: string;
  to: string;
  /** The recording goes a little further, so that it does not loop inside the slice. */
  recordedTo: string;
  startX: number;
  /** The train has got at least this far. */
  endX: [min: number, max: number];
}

const SLICES: Slice[] = [
  { name: 'arrival and stop, seen from concourse', preset: 'concourse', train: 'TS-13', from: '07:07:00', to: '07:07:15', recordedTo: '07:07:30', startX: -40, endX: [0, 0] },
  { name: 'arrival and stop, seen from Peron', preset: 'platform', train: 'TS-13', from: '07:07:00', to: '07:07:15', recordedTo: '07:07:30', startX: -40, endX: [0, 0] },
  { name: 'departure, the fastest movement', preset: 'platform', train: 'TS-11', from: '07:01:05', to: '07:01:30', recordedTo: '07:01:40', startX: 0, endX: [-159, -143] },
];

/**
 * Loads on a paused Playwright clock that only the test advances: a frame every 16 ms of page time however
 * slow the renderer is, and no drawing. The slice starts once the camera has landed, whatever loading took.
 */
async function startSlice(page: Page, slice: Slice): Promise<void> {
  await page.clock.install({ time: EPOCH });
  await page.clock.pauseAt(EPOCH + 1000);
  await installDrawSwitch(page, false);
  const release = await serveFixture(page, recordingBetween(slice.from, slice.recordedTo), true);
  await gotoViewer(page, { mockRate: 1 });

  const advanceUntil = (message: string, done: () => Promise<boolean>) =>
    expect
      .poll(
        async () => {
          await page.clock.runFor(200);
          return done();
        },
        { message, intervals: [20], timeout: 45_000 },
      )
      .toBe(true);
  await advanceUntil('scene ready, loading screen gone', () =>
    page.evaluate(() => window.__viewer?.ready === true && !document.querySelector('.splash')),
  );
  await pickView(page, slice.preset);
  const landed = landmarkAt(page, slice.preset);
  await advanceUntil(`camera on ${slice.preset}`, async () => {
    return distance(await project(page, { kind: 'facility', id: LANDMARK[slice.preset] }), landed) <= LANDED_PX;
  });

  expect(await page.evaluate(() => window.__viewer?.simTime()), 'no data before the release').toBeNull();
  release();
  await expect.poll(() => simTime(page), { message: 'the slice starts at its first second' }).toBe(slice.from);
}

for (const slice of SLICES) {
  test(`${slice.name}: the rendered train follows, at most 0.5 m per frame`, async ({ page }) => {
    await startSlice(page, slice);
    await page.evaluate((id) => window.__viewer!.startFrameLog(id), slice.train);

    const pose = PRESETS[slice.preset];
    const durationMs = (toSeconds(slice.to) - toSeconds(slice.from)) * 1000;
    const inView = new Set<number>();
    for (let t = 0; t < durationMs; t += CHECK_MS) {
      await page.clock.runFor(Math.min(CHECK_MS, durationMs - t));
      const seen = await page.evaluate((id) => ({
        x: window.__viewer!.trainX(id),
        point: window.__viewer!.project({ kind: 'train', id }),
      }), slice.train);
      if (seen.x === null) continue; // the group takes a frame or two to mount; the log below must start at startX
      const expected = screenPointInView(page, pose, [seen.x, PICK_Y, TRACK_Z[2]]);
      if (expected === null) {
        expect(seen.point, `project(train) at x ${seen.x}, out of view`).toBeNull();
      } else {
        expect(distance(seen.point, expected), `project(train) follows the group at x ${seen.x}`).toBeLessThanOrEqual(LANDED_PX);
        inView.add(seen.x);
      }
    }

    const xs = await page.evaluate(() => window.__viewer!.stopFrameLog());
    expect(await simTime(page), 'the slice ends where it should').toBe(slice.to);
    expect(xs.length, 'rendered frames in the slice').toBeGreaterThan(durationMs / 20);
    let max = 0;
    for (let i = 1; i < xs.length; i++) max = Math.max(max, Math.abs(xs[i]! - xs[i - 1]!));
    const low = Math.min(...xs);
    const high = Math.max(...xs);
    console.log(`VIEW-03 ${slice.name}: ${JSON.stringify({ max, low, high, frames: xs.length, inView: inView.size })}`);

    expect(xs[0], 'x at the start').toBe(slice.startX);
    expect(low, 'inside the station box').toBeGreaterThanOrEqual(CLIP_X[0]);
    expect(high, 'inside the station box').toBeLessThanOrEqual(CLIP_X[1]);
    expect(max, 'metres moved in one frame').toBeLessThanOrEqual(MAX_STEP_M);
    expect(xs.at(-1), 'x at the end').toBeGreaterThanOrEqual(slice.endX[0]);
    expect(xs.at(-1), 'x at the end').toBeLessThanOrEqual(slice.endX[1]);
    if (slice.endX[0] === slice.endX[1]) {
      // It stands still for the last two seconds.
      expect(new Set(xs.slice(-2000 / 16)), 'stopped').toEqual(new Set([slice.endX[0]]));
    }
    expect(inView.size, 'distinct positions checked on screen').toBeGreaterThanOrEqual(10);
  });
}

test('no test hooks without the flag', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.clock-sim')).toHaveText(/^\d\d\.\d\d\.\d\d WIB$/);
  await expect(page.locator('.splash')).toHaveCount(0, { timeout: 90_000 });
  expect(await page.evaluate(() => '__viewer' in window)).toBe(false);
});
