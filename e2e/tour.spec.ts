import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { isPortrait } from '../src/camera/fov';
import { presetPose } from '../src/camera/presets';
import type { Snapshot } from '../src/contracts/types';
import { address, cameraEye, catalog, expect, expectOneLineDisclaimer, gotoViewer, installDrawSwitch, MOBILE_VIEWPORT, popup, serveFixture, setLang, snapshotAt, test, waitLanded, waitScene, waitStartView } from './helpers';

// A docked train and an incident with its toast.
const DAY = snapshotAt('07:06:00');
const NIGHT: Snapshot = {
  ...DAY,
  sim_time: '01:30:00',
  trains: [],
  incidents: [],
  alerts: [],
  platforms: DAY.platforms.map(({ track }) => ({ track, waiting: 0, occupancy: 0, crowd_level: 'normal' as const })),
};

test.use({ reducedMotion: 'reduce' });

/** A person's browser on a first visit: the tour does not open for a script. */
async function visit(page: Page, state: Snapshot, query = {}): Promise<void> {
  await installDrawSwitch(page, false);
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }));
  await serveFixture(page, [state]);
  await page.goto(address(query));
  await waitScene(page);
}

/** What stands on the scene and touches the card, or the popup of step 4. */
function touching(page: Page, what = '.tour'): Promise<string[]> {
  return page.evaluate((what) => {
    const card = document.querySelector(what)!.getBoundingClientRect();
    return ['.header', '.toast', '.popup-box', '.occupancy-strip', '.station-panel', '.camera-toolbar', '.floor-switch', '.disclaimer-bar'].filter((selector) =>
      Array.from(document.querySelectorAll(selector)).some((el) => {
        const r = el.getBoundingClientRect();
        const shown = r.width > 0 && getComputedStyle(el).visibility === 'visible' && selector !== what;
        return shown && r.left < card.right && r.right > card.left && r.top < card.bottom - 0.5 && r.bottom > card.top + 0.5;
      }),
    );
  }, what);
}

for (const [viewport, lang, touch] of [
  [{ width: 1280, height: 800 }, 'id', false],
  [{ width: 1024, height: 768 }, 'en', false],
  [MOBILE_VIEWPORT, 'en', true],
  [{ width: 360, height: 740 }, 'id', true],
  [{ width: 844, height: 390 }, 'id', true],
  [{ width: 780, height: 360 }, 'id', true],
  [{ width: 640, height: 400 }, 'id', false],
  [{ width: 640, height: 560 }, 'en', false],
] as const) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport, hasTouch: touch, isMobile: touch });

    test(`first visit (${lang}): six steps from the entrance over the platform, each shows what it is about, clear of the card`, async ({ page }, testInfo) => {
      const text = catalog(lang);
      await setLang(page, lang);
      await visit(page, DAY);
      const card = page.locator('.tour');
      const next = card.locator('.tour-next');
      await expect(card).toBeVisible();
      await expect(next).toBeFocused();
      const train = popup(page, `train:${DAY.trains.find((t) => t.state === 'boarding')!.id}`);
      for (const step of [1, 2, 3, 4, 5, 6]) {
        await expect(card.getByRole('heading')).toHaveText(text[`tour.${step}.title`]!);
        // Mock mode has no way between real time and a recording to tell about.
        await expect(card).toContainText(text[step === 3 && touch ? 'tour.3.body.touch' : step === 5 ? 'tour.5.body.mock' : `tour.${step}.body`]!);
        if (step === 1) await waitStartView(page);
        // TS-12 stands on track 1.
        if (step === 2) await expect.poll(() => cameraEye(page)).toEqual(presetPose('arrival-1', isPortrait(viewport.width, viewport.height), viewport.width, viewport.height).eye);
        if (step === 3) await waitLanded(page, 'concourse');
        await expect(train).toHaveCount(step === 4 ? 1 : 0);
        if (step === 4) {
          await expect(train).toHaveAttribute('data-placed', 'true');
          if (viewport.width >= 600) await expect.poll(() => touching(page, '.popup-box'), { message: 'nothing under or over the popup' }).toEqual([]);
        }
        const about = { 5: '.clock', 6: '.cam-views' }[step];
        if (about) {
          const target = page.locator(about);
          await expect(target).toHaveCSS('outline-style', 'solid');
          await expect(target).toHaveCSS('outline-width', '3px');
          await expect(target).toBeInViewport({ ratio: 1 });
        }
        await expect(card).toBeInViewport({ ratio: 1 });
        await expect.poll(() => touching(page), { message: `step ${step}: nothing under or over the card` }).toEqual([]);
        if (viewport.width >= 600 && viewport.height < 510) await expect(page.locator('.toast'), 'no room for a message, and none is cut').toBeHidden();
        await expectOneLineDisclaimer(page.locator('.disclaimer-bar'), lang);
        await page.screenshot({ path: testInfo.outputPath(`step-${step}.png`) });
        if (step === 4) {
          const { violations } = await new AxeBuilder({ page }).include('.tour').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
          expect(violations).toEqual([]);
        }
        await next.click();
      }
      await expect(card).toHaveCount(0);
      expect(await page.evaluate(() => localStorage.getItem('tour'))).toBe('seen');
    });
  });
}

for (const [width, height] of [[640, 360], [375, 553]] as const) {
  test(`${width}x${height} with the largest text: nothing lies on the card, and its words scroll under its buttons, which stay in sight`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'mrt3d_prefs', value: 'text=larger&read=easy', url: baseURL! }]);
    await page.setViewportSize({ width, height });
    await visit(page, DAY);
    for (let step = 1; step <= 6; step++) {
      await expect(page.locator('.tour-step')).toContainText(`${step}`);
      if (step === 4) await expect(page.locator('.popup-anchor[data-placed]')).toHaveCount(1);
      await expect.poll(() => touching(page), `step ${step}`).toEqual([]);
      for (const button of await page.locator('.tour-buttons > button').all()) await expect(button).toBeInViewport({ ratio: 1 });
      await page.locator('.tour > [aria-live] > p').last().scrollIntoViewIfNeeded();
      await page.locator('.tour-next').click();
    }
    await expect(page.locator('.tour')).toHaveCount(0);
  });
}

test('with the station panel open, to which step 4 points, the buttons of its card are free in a narrow window', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 360 });
  await visit(page, DAY);
  for (let step = 1; step < 4; step++) await page.locator('.tour-next').click();
  await expect(page.locator('.popup-anchor[data-placed]')).toHaveCount(1);
  await page.locator('.panel-tab').click();
  await expect(page.locator('.station-panel')).toHaveAttribute('data-expanded', 'true');
  for (const width of [640, 740]) {
    await page.setViewportSize({ width, height: 360 });
    const covered = () =>
      page.locator('.tour-buttons > button').evaluateAll((buttons) =>
        buttons
          .filter((button) => {
            const r = button.getBoundingClientRect();
            return [r.left + 2, r.right - 2].some((x) => !button.contains(document.elementFromPoint(x, r.top + r.height / 2)));
          })
          .map((button) => button.textContent),
      );
    await expect.poll(covered, `${width} px`).toEqual([]);
  }
});

test('a small phone held sideways with the largest text: "Lanjut" of step 4 is free', async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: 'mrt3d_prefs', value: 'text=larger&read=easy', url: baseURL! }]);
  await page.setViewportSize({ width: 640, height: 360 });
  await visit(page, DAY);
  for (let step = 1; step < 4; step++) await page.locator('.tour-next').click();
  await expect(page.locator('.popup-anchor[data-placed]')).toHaveCount(1);
  await page.setViewportSize({ width: 599, height: 360 });
  await expect.poll(() => touching(page, '.tour-next')).toEqual([]);
});

test('a tablet turned upright while the train is shown gets the place for that window', async ({ page }) => {
  await page.setViewportSize({ width: 962, height: 601 });
  await visit(page, DAY);
  await page.locator('.tour-next').click();
  /** How far the camera looks to the side, metres a metre ahead. */
  const aside = () => page.evaluate(() => { const [x, , z] = window.__viewer!.camera().dir; return z / -x; });
  const wanted = (upright: boolean, width: number, height: number) => {
    const { eye, target } = presetPose('arrival-1', upright, width, height);
    return (target[2] - eye[2]) / (eye[0] - target[0]);
  };
  await expect.poll(aside).toBeCloseTo(wanted(false, 962, 601), 2);
  await page.setViewportSize({ width: 601, height: 906 });
  await expect.poll(aside).toBeCloseTo(wanted(true, 601, 906), 2);
});

test('at night without trains the tour shows the platform and the lift as example; Esc closes the tour with it, and Bantuan opens the tour again', async ({ page }) => {
  await visit(page, NIGHT);
  const card = page.locator('.tour');
  await card.getByRole('button', { name: 'Lanjut' }).click();
  await waitLanded(page, 'platform');
  for (let n = 0; n < 2; n++) await card.getByRole('button', { name: 'Lanjut' }).click();
  await expect(popup(page, 'facility:LFT-1')).toBeVisible();
  // An open menu takes Esc first.
  await page.keyboard.press('v');
  await expect(page.getByRole('menu', { name: 'Tampilan' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu', { name: 'Tampilan' })).toHaveCount(0);
  await expect(card).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
  await expect(page.locator('.popup-anchor')).toHaveCount(0);

  const help = page.getByRole('button', { name: 'Bantuan' });
  await help.click();
  await page.getByRole('button', { name: 'Buka tur' }).click();
  await expect(page.getByRole('dialog', { name: 'Anda di pintu masuk' })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Bantuan' })).toHaveCount(0);
  await waitStartView(page);
  await card.getByRole('button', { name: 'Lewati tur' }).click();
  await expect(card).toHaveCount(0);
  await expect(help).toBeFocused();
});

test('it does not open by itself with ?focus=, on a second visit or for a script', async ({ page, context }) => {
  // Longer than the first flight, after which the card comes.
  const wait = 3500;
  await visit(page, DAY, { focus: 'ESC-P2' });
  await page.waitForTimeout(wait);
  await expect(page.locator('.tour')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('tour')), 'a link to one object is not the first visit').toBeNull();
  await page.goto(address());
  await expect(page.locator('.tour')).toBeVisible({ timeout: 45_000 });
  await page.reload();
  await waitScene(page);
  await page.waitForTimeout(wait);
  await expect(page.locator('.tour')).toHaveCount(0);

  const script = await context.newPage();
  await script.addInitScript(() => localStorage.removeItem('tour'));
  await gotoViewer(script);
  await waitScene(script);
  await script.waitForTimeout(wait);
  await expect(script.locator('.tour')).toHaveCount(0);
});
