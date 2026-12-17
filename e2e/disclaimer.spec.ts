import type { Locator, Page, TestInfo } from '@playwright/test';
import {
  SELECTED,
  clickPeronEscalator,
  clickTrain,
  DISCLAIMER_EN,
  DISCLAIMER_ID,
  drawFrames,
  expect,
  facilityOutage,
  gotoViewer,
  goPreset,
  holdRequests,
  installDrawSwitch,
  MOBILE_VIEWPORT,
  NARROW_VIEWPORTS,
  serveFixture,
  setLang,
  snapshotAt,
  stopDrawing,
  test,
  VIEWPORTS,
  waitScene,
  withOutages,
} from './helpers';

type Lang = 'id' | 'en';

async function expectDisclaimer(page: Page, root: Locator, lang: Lang): Promise<void> {
  const en = root.getByText(DISCLAIMER_EN, { exact: true });
  await expect(en).toBeInViewport({ ratio: 1 });
  if (lang === 'id') {
    const id = root.getByText(DISCLAIMER_ID, { exact: true });
    await expect(id).toBeInViewport({ ratio: 1 });
    expect((await id.boundingBox())!.y, 'ID line is above EN').toBeLessThan((await en.boundingBox())!.y);
  } else {
    await expect(page.getByText(DISCLAIMER_ID)).toHaveCount(0);
  }
  const scroll = await page.evaluate(() => {
    const el = document.scrollingElement!;
    return { x: el.scrollWidth - window.innerWidth, y: el.scrollHeight - window.innerHeight };
  });
  expect(scroll.x, 'horizontal page scroll').toBeLessThanOrEqual(0);
  expect(scroll.y, 'vertical page scroll').toBeLessThanOrEqual(0);
}

async function expectUncovered(root: Locator): Promise<void> {
  const covered = await root.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hits: string[] = [];
    for (const fx of [0.05, 0.5, 0.95]) {
      for (const fy of [0.15, 0.5, 0.85]) {
        const top = document.elementFromPoint(r.x + fx * r.width, r.y + fy * r.height);
        if (!el.contains(top)) hits.push(`${fx},${fy}: ${top?.className ?? 'nothing'}`);
      }
    }
    return hits;
  });
  expect(covered, 'covered disclaimer points').toEqual([]);
}

async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`) });
}

for (const viewport of [...VIEWPORTS, ...NARROW_VIEWPORTS, MOBILE_VIEWPORT]) {
  for (const lang of ['id', 'en'] as const) {
    test.describe(`${viewport.width}x${viewport.height} ${lang}`, () => {
      test.use({ viewport });
      test.beforeEach(({ page }) => setLang(page, lang));

      test('disclaimer on the loading screen and after ready', async ({ page }, testInfo) => {
        const release = await holdRequests(page, '**/assets/manifest.json');
        await gotoViewer(page);
        const splashBar = page.locator('.splash .disclaimer-bar');
        await expectDisclaimer(page, splashBar, lang);
        await expectUncovered(splashBar);
        await expect(page.locator('html')).toHaveAttribute('lang', lang);
        await shot(page, testInfo, 'loading');

        release();
        await waitScene(page);
        const bar = page.locator('.disclaimer-bar');
        await expectDisclaimer(page, bar, lang);
        await expectUncovered(bar);
        await shot(page, testInfo, 'ready');
      });

      test('three toasts and two popups stay clear of the bar', async ({ page }, testInfo) => {
        test.skip(viewport.width < 600, 'phones: popups give way to the sheet; toasts are covered by alerts.spec');
        const alerts = [
          facilityOutage('LFT-1', 'critical', 1),
          facilityOutage('ESC-P2', 'warning', 2),
          facilityOutage('GATE-1', 'critical', 3),
        ];
        await serveFixture(page, [withOutages(snapshotAt('07:16:30'), alerts)]);
        // Only layout and stacking are read; the canvas is drawn for the screenshot.
        await installDrawSwitch(page);
        await gotoViewer(page);
        await waitScene(page);
        await stopDrawing(page);
        await goPreset(page, 'platform');
        if (viewport.width >= 1200) {
          await clickTrain(page, 'TS-14', 1);
          await expect(page.locator(SELECTED)).toHaveCount(1);
          await clickPeronEscalator(page);
        } else {
          // Below 1200 px the camera toolbar covers track 1's only gap seen from Peron: the train is chosen in the
          // station panel instead (the keyboard path to 3D selection), which flies to it.
          await clickPeronEscalator(page);
          await expect(page.locator(SELECTED)).toHaveCount(1);
          await page.keyboard.press(']');
          // The escalator revealed its row on Fasilitas; the train list is on Kereta.
          await page.getByRole('tab', { name: /^(Kereta|Trains)/ }).focus();
          await page.keyboard.press('Enter');
          await page.locator('.panel-row[data-target="train:TS-14"]').focus();
          await page.keyboard.press('Enter');
          await page.keyboard.press(']');
        }

        const popups = page.locator('.popup-anchor[data-placed] .popup-box');
        const toasts = page.locator('.toast');
        await expect(popups).toHaveCount(2);
        await expect(toasts).toHaveCount(3);
        // The entry animations move and scale the cards; compare the boxes they settle in.
        await expect
          .poll(() =>
            page.evaluate(
              () =>
                document.getAnimations().filter((a) => {
                  const el = a.effect instanceof KeyframeEffect ? a.effect.target : null;
                  return a.playState === 'running' && el?.closest('.popup-box, .toast-stack') != null;
                }).length,
            ),
          )
          .toBe(0);

        // Whole cards, compared as boxes: an intersection ratio of a card at a fractional position reads 0.99999994.
        // A toast past the stack's bottom edge would be clipped by it.
        const screen = { x: 0, y: 0, ...viewport };
        const stack = (await page.locator('.toast-stack').boundingBox())!;
        for (const [cards, room] of [[popups, screen], [toasts, stack]] as const) {
          for (const el of await cards.all()) {
            const r = (await el.boundingBox())!;
            const whole =
              r.x >= room.x && r.y >= room.y && r.x + r.width <= room.x + room.width && r.y + r.height <= room.y + room.height;
            expect(whole, `${JSON.stringify(r)} is whole inside ${JSON.stringify(room)}`).toBe(true);
            await expect(el).toBeVisible();
          }
        }

        // Toasts paint over popups, so a popup under one cannot be read or closed.
        for (const card of await popups.all()) {
          const a = (await card.boundingBox())!;
          for (const toast of await toasts.all()) {
            const b = (await toast.boundingBox())!;
            const apart = a.x >= b.x + b.width || b.x >= a.x + a.width || a.y >= b.y + b.height || b.y >= a.y + a.height;
            expect(apart, `popup ${JSON.stringify(a)} is clear of toast ${JSON.stringify(b)}`).toBe(true);
          }
        }

        const bar = page.locator('.disclaimer-bar');
        const c = (await bar.boundingBox())!;
        for (const el of [...(await popups.all()), ...(await toasts.all())]) {
          const r = (await el.boundingBox())!;
          const apart = r.x >= c.x + c.width || c.x >= r.x + r.width || r.y >= c.y + c.height || c.y >= r.y + r.height;
          expect(apart, `${JSON.stringify(r)} is clear of the bar ${JSON.stringify(c)}`).toBe(true);
        }
        await expectDisclaimer(page, bar, lang);
        await expectUncovered(bar);

        // Decision 74: each platform's crowd level stays readable in the strip's row labels, whole and clear of popups,
        // toasts and the bar.
        const labels = page.locator('.occupancy-strip .strip-rows');
        await expect(labels.locator('.strip-track')).toHaveText(lang === 'id' ? ['Jalur 1', 'Jalur 2'] : ['Track 1', 'Track 2']);
        await expect(labels.locator('.status-badge svg')).toHaveCount(2);
        await expectUncovered(labels);
        const l = (await labels.boundingBox())!;
        expect(l.x >= 0 && l.y >= 0 && l.x + l.width <= viewport.width && l.y + l.height <= viewport.height, 'labels on screen').toBe(true);
        for (const el of [...(await popups.all()), ...(await toasts.all()), bar]) {
          const r = (await el.boundingBox())!;
          const apart = r.x >= l.x + l.width || l.x >= r.x + r.width || r.y >= l.y + l.height || l.y >= r.y + r.height;
          expect(apart, `${JSON.stringify(r)} is clear of the strip's crowd labels ${JSON.stringify(l)}`).toBe(true);
        }
        await drawFrames(page);
        await shot(page, testInfo, 'popups-and-toasts');
      });
    });
  }
}
