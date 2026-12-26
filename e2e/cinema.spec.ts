import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { cameraEye, catalog, DISCLAIMER_ID, expect, gotoViewer, installDrawSwitch, MOBILE_VIEWPORT, openViewer, popup, test, waitLanded, waitScene } from './helpers';

/** The shot at the roundabout (VIEW-25). Its way there, its path and its end are unit-tested (src/cinema); here is what only a browser knows, without a picture. */
const id = catalog('id');
const shot = (page: Page) => page.getByRole('dialog', { name: id['cinema.title']! });
/** The shaders of the streets take a while without a GPU; the camera waits for them where it is. */
const plays = async (page: Page) => {
  await expect(shot(page)).toBeVisible();
  await expect(shot(page).getByRole('status')).toHaveCount(0, { timeout: 30_000 });
};

test.use({ viewport: { width: 1280, height: 800 } });

test('from the menu: only the scene is left; Esc puts view, floor and focus back', async ({ page }) => {
  await installDrawSwitch(page, false);
  await openViewer(page, { world: 1 });
  await waitLanded(page, 'overview');
  const before = await cameraEye(page);
  const summary = page.locator('#station-summary');
  await expect(summary).toContainText(`Lantai yang terlihat: ${id['floor.all']!}.`);
  await page.locator('.cam-views').click();
  await page.getByRole('menuitem', { name: id['camera.cinema']! }).click();
  await plays(page);
  for (const part of ['.header', '.camera-toolbar', '.floor-switch', '.station-panel', '.occupancy-strip', '.disclaimer-bar']) await expect(page.locator(part), part).toBeHidden();
  // Only the dialog can be reached: its two buttons and the link of the map, round and round.
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement === document.body || document.activeElement!.closest('.cinema') !== null)).toBe(true);
  }
  await expect.poll(async () => (await cameraEye(page))[0], { timeout: 20_000 }).toBeLessThan(-300);
  await page.keyboard.press('Escape');
  await expect(shot(page)).toHaveCount(0);
  await expect(page.locator('.header')).toBeVisible();
  await expect(page.locator('.cam-views')).toBeFocused();
  await expect(summary).toContainText(`Lantai yang terlihat: ${id['floor.all']!}.`);
  await expect.poll(() => cameraEye(page)).toEqual(before);
});

test('by key, over an open popup, which is there again after a click', async ({ page }) => {
  await installDrawSwitch(page, false);
  await openViewer(page, { focus: 'LFT-1', world: 1 });
  const open = popup(page, 'facility:LFT-1');
  await expect(open).toHaveAttribute('data-placed', 'true');
  await page.keyboard.press('c');
  await plays(page);
  await expect(open).toBeHidden();
  await page.mouse.click(640, 400);
  await expect(shot(page)).toHaveCount(0);
  await expect(open).toBeVisible();
});

for (const { width, height, shape } of [
  { width: 1280, height: 800, shape: 2.39 },
  { ...MOBILE_VIEWPORT, shape: 0.8 },
  { width: 844, height: 390, shape: 2.39 },
]) {
  test.describe(`${width}x${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: width < 1280, isMobile: width < 1280 });

    test('by its link: the picture between the bars, which hold the disclaimer, the credit and the way out', async ({ page }) => {
      await installDrawSwitch(page, false);
      // As a person's browser on a first visit: the guided tour would open by itself.
      await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }));
      await gotoViewer(page, { cinema: 1, world: 1 });
      await waitScene(page);
      await plays(page);
      const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
      const picture = await box('.cinema-picture');
      expect(picture.width / picture.height).toBeCloseTo(shape, 1);
      expect(await box('canvas[data-engine]'), 'the canvas keeps its size').toEqual({ x: 0, y: 0, width, height });
      for (const text of [page.getByText(DISCLAIMER_ID), page.getByRole('link', { name: id['world.credit']! }), page.getByRole('button', { name: id['cinema.exit']! })]) {
        const own = shot(page).locator(text);
        await expect(own).toBeInViewport({ ratio: 1 });
        const { y, height: tall } = (await own.boundingBox())!;
        expect(y + tall <= picture.y || y >= picture.y + picture.height, 'outside the picture').toBe(true);
      }
      const { violations } = await new AxeBuilder({ page }).include('.cinema').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
      await page.getByRole('button', { name: id['cinema.exit']! }).click();
      await expect(shot(page)).toHaveCount(0);
      await expect(page.locator('.tour'), 'no tour after it').toHaveCount(0);
    });
  });
}

test('when it does not come: a note says so, and the page stays as it is', async ({ page }) => {
  await installDrawSwitch(page, false);
  await page.route(/\/app\/Cinema-[^/]+\.js$/, (route) => route.abort());
  await openViewer(page, { world: 1 });
  await page.keyboard.press('c');
  await expect(page.locator('.cam-note')).toHaveText(id['camera.cinema.missing']!);
  await expect(shot(page)).toHaveCount(0);
  await expect(page.locator('.header')).toBeVisible();
});

test.describe('with less motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('its link says why nothing plays', async ({ page }) => {
    await installDrawSwitch(page, false);
    await gotoViewer(page, { cinema: 1, world: 1 });
    // It goes after three seconds, so nothing else is waited for.
    await expect(page.locator('.cam-note')).toHaveText(id['camera.cinema.reduced']!, { timeout: 45_000 });
    await expect(shot(page)).toHaveCount(0);
  });
});
