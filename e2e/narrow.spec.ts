import type { Page } from '@playwright/test';
import { PRESETS } from '../src/camera/presets';
import type { Snapshot } from '../src/contracts/types';
import { TRACK_Z } from '../src/scene/layout';
import {
  SELECTED,
  clickPeronEscalator,
  clickScene,
  clickTrain,
  drawFrames,
  expect,
  facilityOutage,
  goPreset,
  installDrawSwitch,
  MOBILE_VIEWPORT,
  NARROW_VIEWPORTS,
  nextFrames,
  openViewer,
  PERON_AIM,
  PERON_ESCALATOR,
  popup,
  screenPoint,
  serveFixture,
  setLang,
  snapshotAt,
  stopDrawing,
  test,
  waitLanded,
  withOutages,
} from './helpers';

// Owner decision 2026-11-22 (2A): the viewer beside the dashboard, each about 720 px wide.

const STOPPED = snapshotAt('06:58:30');
/** The longest words the header can hold. */
const LONGEST: Snapshot = {
  ...STOPPED,
  clock: { ...STOPPED.clock, mode: 'simulated', day_type: 'weekend_holiday', multiplier: 60, paused: true },
};
const HOUR_MS = 3_600_000;
const EPOCH = Date.parse('2026-01-01T00:00:00Z');

/** Serves the states an hour apart on a fake clock, so each stays until `advanceState`. */
async function serveStates(page: Page, states: Snapshot[]): Promise<void> {
  await page.clock.install({ time: EPOCH });
  const timeline = [...states, states.at(-1)!].map((state, i) => ({
    ...state,
    seq: i + 1,
    emitted_at: new Date(EPOCH + i * HOUR_MS).toISOString(),
  }));
  await serveFixture(page, timeline);
}

async function advanceState(page: Page): Promise<void> {
  await page.clock.fastForward(HOUR_MS);
}

const HUD_PARTS = '.brand, .clock, .header-tools > *, .header-toggle, .crowd-labels, .camera-toolbar, .floor-switch, .panel-tab, .disclaimer-bar';

for (const viewport of [...NARROW_VIEWPORTS, MOBILE_VIEWPORT]) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });
    const mobile = viewport.width < 600;

    for (const lang of ['id', 'en'] as const) {
      test(`hud is whole, apart and reachable by keyboard (${lang})`, async ({ page }, testInfo) => {
        await setLang(page, lang);
        await serveFixture(page, [LONGEST]);
        await installDrawSwitch(page);
        await openViewer(page);
        await stopDrawing(page);
        await expect(page.locator('.mode-chip[data-mode="paused"]:visible')).toHaveCount(1);

        const problems = await page.evaluate((selector) => {
          // Hidden parts (the tools behind the mobile menu button, the toggle on wide screens) are not checked.
          const parts = Array.from(document.querySelectorAll<HTMLElement>(selector)).filter((el) => el.checkVisibility());
          const band = document.querySelector('.header')!.getBoundingClientRect();
          const found: string[] = [];
          const boxes = parts.map((el) => ({ el, r: el.getBoundingClientRect(), name: el.className || el.tagName }));
          for (const { el, r, name } of boxes) {
            if (r.width < 1 || r.height < 1) found.push(`${name} is not shown`);
            if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) found.push(`${name} is off screen`);
            if (el.closest('.header') && (r.top < band.top || r.bottom > band.bottom)) found.push(`${name} spills out of the band`);
            if (el.tagName !== 'IMG' && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0) found.push(`${name} is clipped`);
            if (el.matches('.clock-sim, .mode-label')) {
              const lines = new Set(
                Array.from(el.childNodes)
                  .filter((node) => node.nodeType === Node.TEXT_NODE)
                  .flatMap((node) => {
                    const range = document.createRange();
                    range.selectNodeContents(node);
                    return Array.from(range.getClientRects()).map((line) => Math.round(line.top));
                  }),
              );
              if (lines.size > 1) found.push(`${name} "${el.textContent}" breaks across lines`);
            }
            const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            if (top && !el.contains(top)) found.push(`${name} is covered by ${top.className}`);
          }
          boxes.forEach((a, i) => {
            for (const b of boxes.slice(i + 1)) {
              if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
              const apart = a.r.right <= b.r.left || b.r.right <= a.r.left || a.r.bottom <= b.r.top || b.r.bottom <= a.r.top;
              if (!apart) found.push(`${a.name} overlaps ${b.name}`);
            }
          });
          if (document.scrollingElement!.scrollWidth > innerWidth) found.push('the page scrolls sideways');
          return found;
        }, HUD_PARTS);
        await drawFrames(page);
        await page.screenshot({ path: testInfo.outputPath('hud.png') });
        expect(problems).toEqual([]);

        const reached = new Set<string>();
        // Brand, station menu, clock, chip, bell, language, theme, accessibility, dashboard link, floors, then the toolbar.
        for (let i = 0; i < 11; i++) {
          await page.keyboard.press('Tab');
          reached.add(await page.evaluate(() => document.activeElement?.className ?? ''));
        }
        for (const part of mobile ? ['brand', 'header-toggle', 'cam-tool'] : ['brand', 'lang-button', 'cam-tool']) {
          expect([...reached].some((name) => name.split(' ').includes(part)), `Tab reaches .${part}`).toBe(true);
        }
      });
    }

    test('real clicks on a train, a platform and an escalator from Peron, and a train from the overview', async ({ page }, testInfo) => {
      test.skip(mobile, 'mobile layout of the scene HUD is step 1.6');
      await serveFixture(page, [STOPPED]);
      await installDrawSwitch(page);
      await openViewer(page);
      await stopDrawing(page);
      await waitLanded(page, 'overview');

      const train = STOPPED.trains.find((t) => t.position_m === 150)!;
      const track = train.track as 1 | 2;
      await clickScene(page, screenPoint(page, PRESETS.overview, [5, 2.5, TRACK_Z[track]]));
      await expect(popup(page, `train:${train.id}`)).toHaveCount(1);
      await page.keyboard.press('Escape');
      await expect(page.locator(SELECTED)).toHaveCount(0);

      await goPreset(page, 'platform');
      await clickTrain(page, train.id, track);
      await expect(popup(page, `train:${train.id}`)).toHaveCount(1);
      await page.keyboard.press('Escape');
      await expect(page.locator(SELECTED)).toHaveCount(0);

      // Platform 1 is behind group 1 from Peron since layout v2: the floor click is on platform 2.
      await clickScene(page, screenPoint(page, PRESETS.platform, PERON_AIM.platform2Floor));
      await expect(popup(page, 'platform:2')).toHaveCount(1);
      await page.keyboard.press('Escape');
      await expect(page.locator(SELECTED)).toHaveCount(0);

      await clickPeronEscalator(page);
      await expect(popup(page, `facility:${PERON_ESCALATOR}`)).toHaveCount(1);
      await drawFrames(page);
      await page.screenshot({ path: testInfo.outputPath('peron-popup.png') });
    });

    test('an open popup steps aside for a toast that arrives', async ({ page }, testInfo) => {
      test.skip(mobile, 'mobile layout of the scene HUD is step 1.6');
      await serveStates(page, [STOPPED, withOutages(STOPPED, [facilityOutage('ESC-P2', 'critical', 1)])]);
      await installDrawSwitch(page);
      await openViewer(page);
      await stopDrawing(page);
      await goPreset(page, 'platform');
      const train = STOPPED.trains.find((t) => t.position_m === 150)!;
      await clickTrain(page, train.id, train.track);
      await expect(page.locator('.popup-anchor[data-placed]')).toHaveCount(1);
      await advanceState(page);
      await expect(page.locator('.toast')).toHaveCount(1);
      await nextFrames(page, 3);
      await drawFrames(page);
      await page.screenshot({ path: testInfo.outputPath('toast-arrived.png') });
      const card = (await page.locator('.popup-anchor[data-placed] .popup-box').boundingBox())!;
      const toast = (await page.locator('.toast').boundingBox())!;
      const apart =
        card.x >= toast.x + toast.width || toast.x >= card.x + card.width || card.y >= toast.y + toast.height || toast.y >= card.y + card.height;
      expect(apart, `popup ${JSON.stringify(card)} is clear of the toast ${JSON.stringify(toast)}`).toBe(true);
    });

    test('a window narrowed after loading gets the wider lens', async ({ page }) => {
      test.skip(mobile, 'mobile layout of the scene HUD is step 1.6');
      await page.setViewportSize({ width: 1280, height: 800 });
      await serveFixture(page, [STOPPED]);
      await installDrawSwitch(page);
      await openViewer(page);
      await stopDrawing(page);
      await waitLanded(page, 'overview');
      await page.setViewportSize(viewport);
      await nextFrames(page, 3);
      await waitLanded(page, 'overview');
    });
  });
}
