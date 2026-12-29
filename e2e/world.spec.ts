import type { Locator, Page } from '@playwright/test';
import { presetPose } from '../src/camera/presets';
import { FACILITY_BOXES } from '../src/scene/layout';
import { cameraEye, catalog, clickScene, DISCLAIMER_ID, drawFrames, expect, gotoViewer, installDrawSwitch, popup, screenPoint, serveFixture, SMALLEST_VIEWPORT, snapshotAt, stopDrawing, test, waitScene, waitStartView } from './helpers';

/** The streets round the station; `?world=0` leaves them out. */
const CHUNK = /\/app\/World-[^/]+\.js$/;
const CREDIT = '.world-credit a';

test.use({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });

const id = catalog('id');
/** What the hidden text says of the street. */
const told = (page: Page): Locator => page.getByText(id['text.floor.street']!);
const roundabout = (page: Page): Locator => page.getByRole('menuitemradio', { name: 'Bundaran', exact: true });

/** Opens the page and returns the requests for the streets. */
async function open(page: Page, query: Record<string, string> = {}): Promise<string[]> {
  const asked: string[] = [];
  page.on('request', (r) => {
    if (CHUNK.test(new URL(r.url()).pathname)) asked.push(r.url());
  });
  await installDrawSwitch(page);
  await serveFixture(page, [snapshotAt('07:06:00')]);
  await gotoViewer(page, { world: '1', ...query });
  await waitScene(page);
  await stopDrawing(page);
  return asked;
}

/** What the credit touches, or touches it: nothing may. */
function touching(page: Page): Promise<string[]> {
  return page.evaluate((credit) => {
    const own = document.querySelector(credit)!.getBoundingClientRect();
    return ['.header', '.floor-switch', '.camera-toolbar', '.occupancy-strip', '.station-panel', '.bottom-sheet', '.toast', '.popup-box', '.placeholder-chip', '.disclaimer-bar p', '.tour', '.views-menu'].filter((selector) =>
      Array.from(document.querySelectorAll(selector)).some((el) => {
        const r = el.getBoundingClientRect();
        // The stack clips a toast that does not fit.
        const bottom = Math.min(r.bottom, el.closest('.toast-stack')?.getBoundingClientRect().bottom ?? r.bottom);
        return r.width > 0 && getComputedStyle(el).visibility === 'visible' && r.left < own.right && r.right > own.left && r.top < own.bottom && bottom > own.top;
      }),
    );
  }, CREDIT);
}

test('left out: nothing is requested, and no credit shows', async ({ page }) => {
  const asked = await open(page, { world: '0' });
  await drawFrames(page, 5);
  expect(asked).toEqual([]);
  await expect(page.locator(CREDIT)).toHaveCount(0);
  await expect(told(page)).toHaveText(id['text.floor.street']!);
  await page.getByRole('button', { name: 'Bantuan' }).click();
  await expect(page.getByText('OpenStreetMap')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.keyboard.press('v');
  await expect(page.getByRole('menuitemradio', { name: 'Pintu masuk B, jalan' })).toBeVisible();
  await expect(roundabout(page)).toHaveCount(0);
});

test('with the street and its credit, away on the other floors', async ({ page }) => {
  const asked = await open(page);
  const credit = page.locator(CREDIT);
  await expect(credit).toBeInViewport({ ratio: 1 });
  expect(asked).toHaveLength(1);
  await expect(credit).toHaveText('© OpenStreetMap contributors');
  await expect(told(page)).toHaveText(`${id['text.floor.street']} ${id['text.world']} ${id['world.traffic']} ${id['cinema.about']}`);
  await expect(credit).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright');
  await expect(page.getByText(DISCLAIMER_ID)).toBeInViewport({ ratio: 1 });
  await expect.poll(() => touching(page)).toEqual([]);

  for (const floor of ['concourse', 'platform', 'all']) {
    await page.locator(`[role=radio][data-floor="${floor}"]`).click();
    await expect(credit, floor).toHaveCount(0);
    await page.locator('[role=radio][data-floor="street"]').click();
    await expect(credit, `back from ${floor}`).toBeVisible();
  }

  await page.keyboard.press('v');
  await roundabout(page).click();
  await expect.poll(() => cameraEye(page)).toEqual(presetPose('roundabout', false).eye);
  await expect(page.locator('[role=radio][data-floor="street"]')).toHaveAttribute('aria-checked', 'true');
  await expect(credit).toBeVisible();

  await page.getByRole('button', { name: 'Bantuan' }).click();
  await expect(page.getByRole('dialog').getByRole('link', { name: 'OpenStreetMap' })).toBeVisible();
});

test('the noise of its surfaces and the picture of its leaves are made beside the page', async ({ page }) => {
  // Each worker ends itself when it has given its pixels away.
  const ended = ['grain', 'leaf'].map((name) => page.waitForEvent('worker', (w) => w.url().includes(name)).then((w) => w.waitForEvent('close')));
  await open(page);
  await Promise.all(ended);
});

test('when the streets do not load, the page is as without them', async ({ page }) => {
  await page.route(CHUNK, (route) => route.abort());
  const asked = await open(page);
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  await drawFrames(page, 5);
  await expect(page.locator(CREDIT)).toHaveCount(0);
  await expect(told(page)).toHaveText(id['text.floor.street']!);
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await page.evaluate(() => window.__viewer!.streetShown())).toBe(true);
  await page.keyboard.press('v');
  await expect(page.getByRole('menuitemradio', { name: 'Pintu masuk B, jalan' })).toBeVisible();
  await expect(roundabout(page), 'no view of what is not there').toHaveCount(0);
});

/** Free room between a menu and header and disclaimer, whichever is less, and the height that shows of the menu. */
const menuRoom = (page: Page, menu: string) =>
  page.locator(menu).evaluate((el) => {
    const { top, bottom } = el.getBoundingClientRect();
    const edge = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
    return { gap: Math.min(top - edge('.header').bottom, edge('.disclaimer-bar').top - bottom), height: bottom - top };
  });

for (const [pointer, sizes] of [
  ['mouse', [[1280, 500], [600, 578], [1280, 578], [1024, 640], [1280, 800], [1920, 1080]]],
  ['touch', [[320, 200], [320, 256], [390, 664], [844, 390], [600, 700], [1280, 683]]],
] as const) {
  test.describe(`${pointer}: the menus of the toolbar`, () => {
    test.use({ hasTouch: pointer === 'touch', isMobile: pointer === 'touch' });

    // In English they are higher.
    for (const text of ['usual', 'larger']) {
      test(`in every window they stay between header and disclaimer, ${text} text`, async ({ page }) => {
        await page.context().addCookies([{ name: 'mrt3d_prefs', value: `lang=en${text === 'usual' ? '' : `&text=${text}`}`, domain: 'localhost', path: '/' }]);
        await open(page);
        for (const [key, menu] of [['v', '.views-menu'], ['?', '.shortcut-sheet']] as const) {
          for (const [width, height] of sizes) {
            await page.setViewportSize({ width, height });
            await page.keyboard.press(key);
            // For some frames after a new window size the parts still stand where they were.
            await expect(async () => {
              const room = await menuRoom(page, menu);
              expect(room.gap, `${menu} ${width}x${height}`).toBeGreaterThanOrEqual(8);
              // At 400 % zoom too there is something to scroll in.
              expect(room.height, `${menu} ${width}x${height}`).toBeGreaterThan(height === 200 ? 60 : 120);
            }).toPass({ timeout: 10_000 });
            await page.keyboard.press('Escape');
          }
        }
      });
    }
  });
}

test.describe('a window where a popup would lie over the credit', () => {
  test.use({ viewport: { width: 900, height: 520 } });

  test('it makes way when the streets come after it', async ({ page }) => {
    let letCome!: () => void;
    const held = new Promise<void>((done) => (letCome = done));
    await page.route(CHUNK, async (route) => {
      await held;
      await route.continue();
    });
    await open(page);
    await waitStartView(page);
    const { centre: [x, , z] } = FACILITY_BOXES['LFT-2'];
    await clickScene(page, screenPoint(page, presetPose('street-a', false), [x, 20, z]));
    await expect(popup(page, 'facility:LFT-2')).toHaveAttribute('data-placed', 'true');
    await expect(page.locator(CREDIT)).toHaveCount(0);
    letCome();
    await expect(page.locator(CREDIT)).toBeVisible();
    await expect.poll(() => touching(page)).toEqual([]);
  });
});

async function menuEndsAboveBar(page: Page) {
  await page.locator('.cam-views').click();
  const bar = (await page.locator('.disclaimer-bar').boundingBox())!;
  for (const part of ['.views-menu', '.camera-toolbar']) {
    const { y, height } = (await page.locator(part).boundingBox())!;
    expect(y + height, `${part} ends above the disclaimer`).toBeLessThanOrEqual(bar.y);
  }
}

for (const [pointer, height] of [['mouse', 578], ['touch', 683]] as const) {
  test.describe(`${pointer}, at the window height where the toolbar moves to the middle`, () => {
    test.use({ viewport: { width: 1280, height }, hasTouch: pointer === 'touch', isMobile: pointer === 'touch' });

    test('the Views menu and its toolbar never go under the disclaimer', async ({ page }) => {
      await open(page);
      for (const h of [height, height - 1, height - 30]) {
        await page.setViewportSize({ width: 1280, height: h });
        await menuEndsAboveBar(page);
        await page.keyboard.press('Escape');
      }
    });
  });
}

test.describe('a phone with the bars of its browser', () => {
  test.use({ viewport: { width: 375, height: 553 }, hasTouch: true, isMobile: true });

  test('touch: the Views menu scrolls instead of going under the disclaimer', async ({ page }) => {
    await open(page);
    await menuEndsAboveBar(page);
  });
});

for (const viewport of [SMALLEST_VIEWPORT, { width: 375, height: 553 }, { width: 390, height: 664 }, { width: 844, height: 390 }, { width: 667, height: 375 }, { width: 600, height: 360 }]) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });

    test('touch: the credit is finger-sized and clear of the rest, also with the sheet or the panel open and in the tour', async ({ page }) => {
      await open(page);
      const credit = page.locator(CREDIT);
      const clear = async (state: string) => {
        await expect(credit, state).toBeInViewport({ ratio: 1 });
        await expect(page.getByText(DISCLAIMER_ID), state).toBeInViewport({ ratio: 1 });
        await expect.poll(() => touching(page), { message: state }).toEqual([]);
      };
      await clear('opened');
      const hit = await credit.evaluate((a) => {
        const { left, width } = a.getBoundingClientRect();
        const { top, bottom } = a.parentElement!.getBoundingClientRect();
        return [top + 43, bottom - 43].some((y) => document.elementFromPoint(left + width / 2, y) === a);
      });
      expect(hit, '44 px high').toBe(true);
      await menuEndsAboveBar(page);
      await clear('Views menu open');
      await page.keyboard.press('Escape');

      await page.getByRole('button', { name: 'Bantuan' }).click();
      await page.getByRole('button', { name: 'Buka tur' }).click();
      await expect(page.locator('.tour')).toBeVisible();
      await clear('tour');
      await page.keyboard.press('Escape');
      await expect(page.locator('.tour')).toHaveCount(0);

      await page.locator('.sheet-handle, .panel-tab').click();
      await clear('sheet or panel open');
    });
  });
}
