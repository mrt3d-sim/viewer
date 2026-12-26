import type { Page } from '@playwright/test';
import { approach, PRESETS, START_VIEW, type CameraPose } from '../src/camera/presets';
import { FACILITY_BOXES, PASSAGES, STREET_Y } from '../src/scene/layout';
import {
  SELECTED,
  cameraPose,
  distance,
  expect,
  flyToOverview,
  goPreset,
  gotoViewer,
  LANDED_PX,
  LANDMARK,
  landmarkAt,
  nextFrames,
  openViewer,
  pickView,
  recordFromOpening,
  screenPoint,
  test,
  waitLanded,
  waitOpen,
  waitScene,
  waitStartView,
  type Point,
  type PillPreset,
} from './helpers';

test.use({ viewport: { width: 1280, height: 800 } });

/** Records the preset landmark's projection on every animation frame until stopped. */
async function recordLandmark(page: Page, preset: PillPreset): Promise<() => Promise<Point[]>> {
  await page.evaluate((id) => {
    const track = { points: [] as { x: number; y: number }[], on: true };
    Object.assign(window, { __landmark: track });
    const step = () => {
      if (!track.on) return;
      const p = window.__viewer?.project({ kind: 'facility', id });
      if (p) track.points.push(p);
      requestAnimationFrame(step);
    };
    step();
  }, LANDMARK[preset]);
  return () =>
    page.evaluate(() => {
      const track = (window as unknown as { __landmark: { points: { x: number; y: number }[]; on: boolean } }).__landmark;
      track.on = false;
      return track.points;
    });
}

/** The front corner of the house at Entrance A on the screen, beside the road. Not its stair: you walk straight at that, so it hardly moves there. */
const corner = (page: Page, pose: CameraPose): Point => {
  const { x, z } = PASSAGES.A[1]!;
  return screenPoint(page, pose, [x[0], STREET_Y, z[1]]);
};

/** Where that corner is before the first flight, and after it. */
const opening = (page: Page) => ({ start: corner(page, approach(PRESETS[START_VIEW])), end: corner(page, PRESETS[START_VIEW]) });

test('the page opens at Entrance A: the camera waits for the loading screen, then walks up to it', async ({ page }) => {
  const stop = await recordFromOpening(page);
  await gotoViewer(page);
  await waitOpen(page);
  await waitStartView(page);
  const points = (await stop()).map((pose) => corner(page, pose));
  const { start, end } = opening(page);
  expect(distance(start, end), 'the walk is visible').toBeGreaterThan(20 * LANDED_PX);
  expect(distance(points[0]!, start), 'still at its start when the loading screen goes').toBeLessThan(distance(start, end) / 4);
  const between = points.filter((p) => distance(p, start) > LANDED_PX && distance(p, end) > LANDED_PX);
  expect(between.length, 'frames between start and landing').toBeGreaterThan(0);
});

test('a press during the first flight cancels it and orbit works', async ({ page }) => {
  // On a clock that only the test advances: the walk takes 2.4 s however slow the machine is.
  const epoch = Date.parse('2026-01-01T00:00:00Z');
  await page.clock.install({ time: epoch });
  await page.clock.pauseAt(epoch + 1000);
  await gotoViewer(page);
  await expect
    .poll(
      async () => {
        await page.clock.runFor(100);
        return page.evaluate(() => window.__viewer !== undefined && !document.querySelector('.splash'));
      },
      { message: 'loading screen gone', intervals: [20], timeout: 45_000 },
    )
    .toBe(true);
  const landmark = async () => corner(page, await cameraPose(page));
  await page.mouse.move(640, 420);
  await page.clock.runFor(800);
  await page.mouse.down();
  await page.clock.runFor(32);
  const held = await landmark();
  const { start, end } = opening(page);
  expect(distance(held, start), 'it had started').toBeGreaterThan(LANDED_PX);
  expect(distance(held, end), 'cancelled before landing').toBeGreaterThan(LANDED_PX);
  // One jump over the rest of the walk, not 180 drawn frames: those take a minute on a machine without a GPU.
  await page.clock.fastForward(3000);
  await page.clock.runFor(100);
  expect(distance(await landmark(), held), 'camera holds after the cancel').toBeLessThanOrEqual(LANDED_PX);

  await page.mouse.move(700, 420, { steps: 5 });
  await page.clock.runFor(100);
  expect(distance(await landmark(), held), 'the drag moves the view').toBeGreaterThan(LANDED_PX);
  await page.mouse.up();
  await page.clock.runFor(100);
  await expect(page.locator(SELECTED)).toHaveCount(0);
});

test('an orbit drag that starts on a facility opens no popup', async ({ page }) => {
  await openViewer(page);
  await goPreset(page, 'platform');
  const c = screenPoint(page, PRESETS.platform, FACILITY_BOXES['ESC-P1'].centre);
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(c.x + 30, c.y, { steps: 3 });
  await page.mouse.move(c.x, c.y, { steps: 3 });
  await page.mouse.up();
  await nextFrames(page, 2);
  await expect(page.locator(SELECTED)).toHaveCount(0);
});

test('mouse (decision 130): left-drag pans, right-drag rotates', async ({ page }) => {
  await openViewer(page);
  await goPreset(page, 'overview');
  const cam = () => page.evaluate(() => window.__viewer!.camera());
  const drag = async (button: 'left' | 'right') => {
    await page.mouse.move(640, 420);
    await page.mouse.down({ button });
    await page.mouse.move(760, 460, { steps: 6 });
    await page.mouse.up({ button });
    await page.waitForTimeout(800); // damping settles
  };
  const angle = (a: number[], b: number[]) => Math.acos(Math.min(1, a.reduce((s, v, i) => s + v * b[i]!, 0)));
  const before = await cam();
  await drag('left');
  const panned = await cam();
  expect(angle(before.dir, panned.dir), 'pan keeps the view direction').toBeLessThan(0.01);
  expect(Math.hypot(...panned.eye.map((v, i) => v - before.eye[i]!)), 'pan moves the eye').toBeGreaterThan(1);
  await drag('right');
  const rotated = await cam();
  expect(angle(panned.dir, rotated.dir), 'rotate turns the view').toBeGreaterThan(0.05);
  await expect(page.locator(SELECTED)).toHaveCount(0);
});

test('one popover at a time: V closes the open help sheet', async ({ page }) => {
  await openViewer(page);
  await page.keyboard.press('?');
  const sheet = page.getByRole('dialog', { name: 'Bantuan' });
  await expect(sheet).toBeVisible();
  await page.keyboard.press('v');
  await expect(page.getByRole('menu', { name: 'Tampilan' })).toBeVisible();
  await expect(sheet).toHaveCount(0);
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('the first flight and presets cut with a crossfade', async ({ page }) => {
    const stopOpening = await recordFromOpening(page);
    await gotoViewer(page);
    await waitScene(page);
    await waitStartView(page);
    const { start, end } = opening(page);
    for (const pose of await stopOpening()) {
      const p = corner(page, pose);
      expect(Math.min(distance(p, start), distance(p, end)), 'no frame between start and landing').toBeLessThanOrEqual(LANDED_PX);
    }
    await flyToOverview(page);
    await waitLanded(page, 'overview');

    // A cut during a fade draws over the picture that is there: its size does not change.
    await expect(page.locator('.camera-crossfade')).toHaveAttribute('width', '0');
    await page.locator('.camera-crossfade').evaluate((el) => {
      new MutationObserver(() => {
        if ((el as HTMLCanvasElement).width > 0) el.setAttribute('data-e2e-faded', 'true');
      }).observe(el, { attributes: true, attributeFilter: ['width'] });
    });
    const from = screenPoint(page, PRESETS.overview, FACILITY_BOXES[LANDMARK.concourse].centre);
    const to = landmarkAt(page, 'concourse');
    const stopPreset = await recordLandmark(page, 'concourse');
    await pickView(page, 'concourse');
    await waitLanded(page, 'concourse');
    for (const p of await stopPreset()) {
      expect(Math.min(distance(p, from), distance(p, to)), 'preset is a cut').toBeLessThanOrEqual(LANDED_PX);
    }
    await expect(page.locator('.camera-crossfade')).toHaveAttribute('data-e2e-faded', 'true');
    await expect(page.locator('.camera-crossfade')).toHaveAttribute('width', '0');
  });
});
