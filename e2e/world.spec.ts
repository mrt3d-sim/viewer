import type { Page } from '@playwright/test';
import { DISCLAIMER_ID, drawFrames, expect, gotoViewer, installDrawSwitch, serveFixture, SMALLEST_VIEWPORT, snapshotAt, stopDrawing, test, waitScene } from './helpers';

/** The streets round the station (`?world=1`), a first version that is off by default. */
const CHUNK = /\/app\/World-[^/]+\.js$/;
const CREDIT = '.world-credit a';

test.use({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });

/** Opens the page and returns the requests for the streets. */
async function open(page: Page, query: Record<string, string> = {}): Promise<string[]> {
  const asked: string[] = [];
  page.on('request', (r) => {
    if (CHUNK.test(new URL(r.url()).pathname)) asked.push(r.url());
  });
  await installDrawSwitch(page);
  await serveFixture(page, [snapshotAt('07:06:00')]);
  await gotoViewer(page, query);
  await waitScene(page);
  await stopDrawing(page);
  return asked;
}

/** What the credit touches, or touches it: nothing may. */
function touching(page: Page): Promise<string[]> {
  return page.evaluate((credit) => {
    const own = document.querySelector(credit)!.getBoundingClientRect();
    return ['.header', '.floor-switch', '.camera-toolbar', '.occupancy-strip', '.station-panel', '.bottom-sheet', '.toast', '.placeholder-chip', '.disclaimer-bar', '.tour'].filter((selector) =>
      Array.from(document.querySelectorAll(selector)).some((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && getComputedStyle(el).visibility === 'visible' && r.left < own.right && r.right > own.left && r.top < own.bottom && r.bottom > own.top;
      }),
    );
  }, CREDIT);
}

test('off by default: nothing is requested, and no credit shows', async ({ page }) => {
  const asked = await open(page);
  await drawFrames(page, 5);
  expect(asked).toEqual([]);
  await expect(page.locator(CREDIT)).toHaveCount(0);
  await page.getByRole('button', { name: 'Bantuan' }).click();
  await expect(page.getByText('OpenStreetMap')).toHaveCount(0);
});

test('on: with the street and its credit, away on the other floors', async ({ page }) => {
  const asked = await open(page, { world: '1' });
  const credit = page.locator(CREDIT);
  await expect(credit).toBeInViewport({ ratio: 1 });
  expect(asked).toHaveLength(1);
  await expect(credit).toHaveText('© OpenStreetMap contributors');
  await expect(credit).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright');
  await expect(page.getByText(DISCLAIMER_ID)).toBeInViewport({ ratio: 1 });
  await expect.poll(() => touching(page)).toEqual([]);

  for (const floor of ['concourse', 'platform', 'all']) {
    await page.locator(`[role=radio][data-floor="${floor}"]`).click();
    await expect(credit, floor).toHaveCount(0);
    await page.locator('[role=radio][data-floor="street"]').click();
    await expect(credit, `back from ${floor}`).toBeVisible();
  }

  await page.getByRole('button', { name: 'Bantuan' }).click();
  await expect(page.getByRole('dialog').getByRole('link', { name: 'OpenStreetMap' })).toBeVisible();
});

test('when the streets do not load, the page is as without them', async ({ page }) => {
  await page.route(CHUNK, (route) => route.abort());
  const asked = await open(page, { world: '1' });
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  await drawFrames(page, 5);
  await expect(page.locator(CREDIT)).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await page.evaluate(() => window.__viewer!.streetShown())).toBe(true);
});

for (const viewport of [SMALLEST_VIEWPORT, { width: 844, height: 390 }]) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });

    test('touch: the credit is finger-sized and clear of the rest', async ({ page }) => {
      await open(page, { world: '1' });
      const credit = page.locator(CREDIT);
      await expect(credit).toBeInViewport({ ratio: 1 });
      await expect(page.getByText(DISCLAIMER_ID)).toBeInViewport({ ratio: 1 });
      await expect.poll(() => touching(page)).toEqual([]);
      const hit = await credit.evaluate((a) => {
        const { left, width, bottom } = a.getBoundingClientRect();
        return document.elementFromPoint(left + width / 2, bottom - 43) === a;
      });
      expect(hit, '44 px high').toBe(true);
    });
  });
}
