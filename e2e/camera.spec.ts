import type { Page } from '@playwright/test';
import { FLY_IN_START, PRESETS } from '../src/camera/presets';
import { FACILITY_BOXES } from '../src/scene/layout';
import {
  SELECTED,
  distance,
  expect,
  goPreset,
  gotoViewer,
  LANDED_PX,
  LANDMARK,
  landmarkAt,
  nextFrames,
  openViewer,
  pickView,
  project,
  screenPoint,
  test,
  waitHooks,
  waitLanded,
  waitScene,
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

test('fly-in waits for the splash, flies and lands on the overview preset', async ({ page }) => {
  await gotoViewer(page);
  // Read on the frame that turns ready: the splash may end before waitHooks polls again.
  const held = await page.waitForFunction(
    (id) => window.__viewer?.ready && { splash: document.querySelectorAll('.splash').length, at: window.__viewer.project({ kind: 'facility', id }) },
    LANDMARK.overview,
    { timeout: 30_000 },
  );
  const { splash, at } = (await held.jsonValue()) as { splash: number; at: Point | null };
  const start = landmarkAt(page, 'overview', FLY_IN_START);
  expect(splash, 'still on the loading screen').toBe(1);
  expect(distance(at, start)).toBeLessThanOrEqual(LANDED_PX);
  const stop = await recordLandmark(page, 'overview');
  await waitScene(page);
  await waitLanded(page, 'overview');
  const points = await stop();
  const end = landmarkAt(page, 'overview');
  const between = points.filter((p) => distance(p, start) > LANDED_PX && distance(p, end) > LANDED_PX);
  expect(between.length, 'frames between start and landing').toBeGreaterThan(0);
});

test('a press during the fly-in cancels it and orbit works', async ({ page }) => {
  await openViewer(page);
  const target = { kind: 'facility', id: LANDMARK.overview } as const;
  await page.mouse.move(640, 420);
  // The splash leaves one render before the flight starts: press once the camera has moved.
  const start = landmarkAt(page, 'overview', FLY_IN_START);
  await page.waitForFunction(
    ({ t, from }) => {
      const p = window.__viewer?.project(t);
      return p != null && Math.hypot(p.x - from.x, p.y - from.y) > 1;
    },
    { t: target, from: start },
    { polling: 50 },
  );
  await page.mouse.down();
  await nextFrames(page, 2);
  const held = await project(page, target);
  expect(held, 'landmark on screen mid-flight').not.toBeNull();
  const end = landmarkAt(page, 'overview');
  expect(distance(held, end), 'cancelled before landing').toBeGreaterThan(LANDED_PX);
  await page.waitForTimeout(3000);
  expect(distance(await project(page, target), held), 'camera holds after the cancel').toBeLessThanOrEqual(LANDED_PX);

  await page.mouse.move(700, 420, { steps: 5 });
  await expect.poll(async () => distance(await project(page, target), held)).toBeGreaterThan(LANDED_PX);
  await page.mouse.up();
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

test('one popover at a time: V closes the open shortcut sheet', async ({ page }) => {
  await openViewer(page);
  await page.keyboard.press('?');
  const sheet = page.getByRole('dialog', { name: 'Pintasan keyboard' });
  await expect(sheet).toBeVisible();
  await page.keyboard.press('v');
  await expect(page.getByRole('menu', { name: 'Tampilan' })).toBeVisible();
  await expect(sheet).toHaveCount(0);
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('fly-in and presets cut with a crossfade', async ({ page }) => {
    await gotoViewer(page);
    await waitHooks(page);
    const start = landmarkAt(page, 'overview', FLY_IN_START);
    const stopFlyIn = await recordLandmark(page, 'overview');
    await waitScene(page);
    await waitLanded(page, 'overview');
    const overview = landmarkAt(page, 'overview');
    for (const p of await stopFlyIn()) {
      expect(Math.min(distance(p, start), distance(p, overview)), 'no frame between start and landing').toBeLessThanOrEqual(LANDED_PX);
    }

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
