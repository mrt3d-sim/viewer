import type { Page } from '@playwright/test';
import { STREET_Y } from '../src/scene/layout';
import { expect, goHookView, gotoViewer, installDrawSwitch, MOBILE_VIEWPORT, stopDrawing, test, waitScene, waitStartView } from './helpers';

interface Frame {
  y: number;
  street: boolean;
}

/** Eye height and whether the street is drawn, on every frame until stopped. */
async function recordStreet(page: Page): Promise<() => Promise<Frame[]>> {
  await page.evaluate(() => {
    const track = { frames: [] as Frame[], on: true };
    Object.assign(window, { __street: track });
    const step = () => {
      if (!track.on) return;
      track.frames.push({ y: window.__viewer!.camera().eye[1]!, street: window.__viewer!.streetShown() });
      requestAnimationFrame(step);
    };
    step();
  });
  return () =>
    page.evaluate(() => {
      const track = (window as unknown as { __street: { frames: Frame[]; on: boolean } }).__street;
      track.on = false;
      return track.frames;
    });
}

async function mouseTilt(page: Page, dy: number): Promise<void> {
  await page.mouse.move(720, 420);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(720, 420 + dy, { steps: 12 });
  await page.mouse.up({ button: 'right' });
}

async function fingerTilt(page: Page, dy: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const from = dy > 0 ? 120 : 420;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 250, y: from }] });
  for (let i = 1; i <= 12; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 250, y: from + (dy * i) / 12 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

for (const { name, tilt, use } of [
  { name: 'the right mouse button', tilt: mouseTilt, use: { viewport: { width: 1440, height: 900 } } },
  { name: 'a finger on a phone', tilt: fingerTilt, use: { viewport: MOBILE_VIEWPORT, hasTouch: true } },
]) {
  test.describe(name, () => {
    test.use(use);

    test('at Entrance A the street stays while the view tilts down hard, and the eye stays above the ground', async ({ page }) => {
      await installDrawSwitch(page);
      await gotoViewer(page);
      await waitScene(page);
      await waitStartView(page);
      await stopDrawing(page);
      const eyeY = () => page.evaluate(() => window.__viewer!.camera().eye[1]!);

      const stop = await recordStreet(page);
      await tilt(page, 300);
      await expect.poll(eyeY, { message: 'looks down from above the entrance' }).toBeGreaterThan(STREET_Y + 10);
      for (let i = 0; i < 3; i++) await tilt(page, -300);
      await expect.poll(eyeY, { message: 'down at the pavement' }).toBeLessThan(STREET_Y + 1.6);
      const frames = await stop();
      expect(frames.filter((f) => !f.street).length, 'frames without the street').toBe(0);
      expect(Math.min(...frames.map((f) => f.y)), 'lowest eye').toBeGreaterThan(STREET_Y + 0.5);
    });

    test('at Entrance B the steepest look down still shows the pavement before the steps', async ({ page }) => {
      await installDrawSwitch(page);
      await gotoViewer(page);
      await waitScene(page);
      await stopDrawing(page);
      await goHookView(page, 'street-b', 'STR-C2');

      const stop = await recordStreet(page);
      await tilt(page, 300);
      const view = () => page.evaluate(() => window.__viewer!.camera());
      await expect.poll(async () => (await view()).dir[1], { message: 'looks straight down' }).toBeLessThan(-0.99);
      const { eye } = await view();
      // The front of the house stands at z −25.3 (`entranceHouses.ts`), the kerb at −18.4.
      expect(eye[2]).toBeLessThan(-18.4);
      expect(eye[2]).toBeGreaterThan(-25.3);
      expect((await stop()).filter((f) => !f.street).length, 'frames without the street').toBe(0);
    });
  });
}
