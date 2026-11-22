import { PRESETS } from '../src/camera/presets';
import type { Snapshot } from '../src/contracts/types';
import { TRACK_Z } from '../src/scene/layout';
import {
  clickEscalator2,
  clickScene,
  clickTrain,
  drawFrames,
  expect,
  facilityOutage,
  goPreset,
  installDrawSwitch,
  NARROW_VIEWPORTS,
  openViewer,
  PERON_AIM,
  popup,
  presetPill,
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
/** The longest words the sign band can hold. */
const LONGEST: Snapshot = {
  ...STOPPED,
  clock: { ...STOPPED.clock, day_type: 'weekend_holiday', multiplier: 60, paused: true },
};
const HUD_PARTS = '.sign-brand > img, .sign-title, .sign-status > *, .mock-banner, .hud-bottom-left, .disclaimer-chip';

for (const viewport of NARROW_VIEWPORTS) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    for (const lang of ['id', 'en'] as const) {
      test(`hud is whole, apart and reachable by keyboard (${lang})`, async ({ page }, testInfo) => {
        await setLang(page, lang);
        await serveFixture(page, [LONGEST]);
        await installDrawSwitch(page);
        await openViewer(page);
        await stopDrawing(page);
        await expect(page.locator('.sign-paused')).toBeVisible();

        const problems = await page.evaluate((selector) => {
          const parts = Array.from(document.querySelectorAll<HTMLElement>(selector));
          const band = document.querySelector('.sign-band')!.getBoundingClientRect();
          const found: string[] = [];
          const boxes = parts.map((el) => ({ el, r: el.getBoundingClientRect(), name: el.className || el.tagName }));
          for (const { el, r, name } of boxes) {
            if (r.width < 1 || r.height < 1) found.push(`${name} is not shown`);
            if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) found.push(`${name} is off screen`);
            if (el.closest('.sign-band') && (r.top < band.top || r.bottom > band.bottom)) found.push(`${name} spills out of the band`);
            if (el.tagName !== 'IMG' && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0) found.push(`${name} is clipped`);
            if (el.matches('.sign-title, .sign-status > span, .sign-link')) {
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
        for (let i = 0; i < 8; i++) {
          await page.keyboard.press('Tab');
          reached.add(await page.evaluate(() => document.activeElement?.className ?? ''));
        }
        for (const part of ['sign-link', 'lang-toggle-segment', 'pill']) {
          expect([...reached].some((name) => name.split(' ').includes(part)), `Tab reaches .${part}`).toBe(true);
        }
      });
    }

    test('real clicks on a train, the platform and ESC-P2 from Peron, and a train from the overview', async ({ page }, testInfo) => {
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
      await expect(page.locator('.popup-anchor')).toHaveCount(0);

      await goPreset(page, 'platform');
      await clickTrain(page, train.id, track);
      await expect(popup(page, `train:${train.id}`)).toHaveCount(1);
      await page.keyboard.press('Escape');
      await expect(page.locator('.popup-anchor')).toHaveCount(0);

      await clickScene(page, screenPoint(page, PRESETS.platform, PERON_AIM.platformFloor(track)));
      await expect(popup(page, `platform:${track}`)).toHaveCount(1);
      await page.keyboard.press('Escape');
      await expect(page.locator('.popup-anchor')).toHaveCount(0);

      await clickEscalator2(page);
      await expect(popup(page, 'facility:ESC-P2')).toHaveCount(1);
      await drawFrames(page);
      await page.screenshot({ path: testInfo.outputPath('peron-popup.png') });
    });

    test('two popups leave the camera presets usable', async ({ page }, testInfo) => {
      const outages = [facilityOutage('ESC-P2', 'warning', 1)];
      await serveFixture(page, [withOutages(snapshotAt('07:16:30'), outages)]);
      await installDrawSwitch(page);
      await openViewer(page);
      await stopDrawing(page);
      await goPreset(page, 'platform');
      await clickTrain(page, 'TS-14', 1);
      await expect(page.locator('.popup-anchor')).toHaveCount(1);
      await clickEscalator2(page);
      await expect(page.locator('.popup-anchor[data-placed]')).toHaveCount(2);
      await drawFrames(page);
      await page.screenshot({ path: testInfo.outputPath('two-popups.png') });
      for (const preset of ['overview', 'concourse', 'platform'] as const) {
        const covered = await presetPill(page, preset).evaluate((el) => {
          const r = el.getBoundingClientRect();
          return !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        });
        expect(covered, `${preset} pill is covered`).toBe(false);
      }
    });
  });
}
