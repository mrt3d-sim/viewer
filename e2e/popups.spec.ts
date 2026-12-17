import { PRESETS } from '../src/camera/presets';
import type { Platform, Train } from '../src/contracts/types';
import type { Page, TestInfo } from '@playwright/test';
import {
  SELECTED,
  catalog,
  clickPeronEscalator,
  clickScene,
  clickTrain,
  drawFrames,
  expect,
  goPreset,
  installDrawSwitch,
  openViewer,
  PERON_AIM,
  popup,
  project,
  recordingBetween,
  screenPoint,
  serveFixture,
  snapshotAt,
  snapshotsDuring,
  stopDrawing,
  test,
  VIEWPORTS,
} from './helpers';

const ID = catalog('id');
const EMPTY = '—';

const percent = (fraction: number) => `${Math.round(fraction * 100)} %`;

function delay(seconds: number): string {
  return seconds === 0 ? EMPTY : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function trainRows(t: Train): Record<string, string> {
  return {
    Muatan: percent(t.load),
    Status: ID[`train.state.${t.state}`]!,
    Jalur: String(t.track),
    Keterlambatan: delay(t.delay_s),
  };
}

function platformRow(p: Platform): { waiting: string; crowd: string; next: string | null } {
  return {
    waiting: `${p.waiting} menunggu`,
    crowd: `${percent(p.occupancy)}·${ID[`crowd.${p.crowd_level}`]}`,
    next: p.next_departure ? `berangkat ${p.next_departure.slice(0, 5).replace(':', '.')}` : null,
  };
}

/** The platform's row in the station panel. */
function readPlatformRow(page: Page, track: number): Promise<{ waiting: string; crowd: string; next: string | null }> {
  return page.locator(`.panel-row[data-target="platform:${track}"]`).evaluate((row) => ({
    waiting: row.querySelector('.plat-waiting')?.textContent ?? '',
    crowd: row.querySelector('.crowd-meter-read')?.textContent ?? '',
    next: row.querySelector('.plat-next')?.textContent ?? null,
  }));
}

/** The popup's rows and the HUD clock, read in one task so both show the same store update. */
function readPopup(page: Page, key: string): Promise<{ time: string; rows: Record<string, string> }> {
  return page.evaluate((k) => {
    const rows: Record<string, string> = {};
    for (const row of Array.from(document.querySelectorAll(`[data-target="${k}"] .popup-row`))) {
      rows[row.querySelector('dt')?.textContent ?? ''] = row.querySelector('dd')?.textContent ?? '';
    }
    return { time: (document.querySelector('.clock-sim')?.textContent ?? '').replace(' WIB', '').replaceAll('.', ':'), rows };
  }, key);
}

/** Clicks raycast and the popups are DOM: after loading, the canvas is drawn for the screenshots only. */
async function openUndrawn(page: Page, query: Record<string, number> = {}): Promise<void> {
  await installDrawSwitch(page);
  await openViewer(page, query);
  await stopDrawing(page);
}

async function drawnShot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await drawFrames(page);
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`) });
}

for (const viewport of VIEWPORTS) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test('train, platform and escalator from Peron; a platform takes no popover slot', async ({ page }, testInfo) => {
      const state = snapshotAt('07:11:30');
      await serveFixture(page, [state]);
      await openUndrawn(page);
      await goPreset(page, 'platform');

      // TS-13 stands at track 2, beside platform 2: the one Peron sees since layout v2.
      const train = state.trains.find((t) => t.id === 'TS-13')!;
      await clickTrain(page, train.id, train.track);
      await expect(popup(page, 'train:TS-13').locator('.popup-title')).toHaveText('Kereta TS-13');
      expect((await readPopup(page, 'train:TS-13')).rows).toEqual(trainRows(train));
      await drawnShot(page, testInfo, 'train');

      // V5: the 1 px teal leader rides on a --surface halo along the same path, and the dot has the same ring.
      // The tracker writes the line on the next frame after the popup mounts.
      await expect
        .poll(() => popup(page, 'train:TS-13').evaluate((el) => Array.from(el.querySelectorAll('line')).every((l) => l.hasAttribute('x1'))))
        .toBe(true);
      const leader = await popup(page, 'train:TS-13').evaluate((el) => {
        const [halo, core] = Array.from(el.querySelectorAll('line'), (l) => ({
          at: ['x1', 'y1', 'x2', 'y2'].map((a) => l.getAttribute(a)),
          width: parseFloat(getComputedStyle(l).strokeWidth),
          stroke: getComputedStyle(l).stroke,
        }));
        return { halo, core, ring: getComputedStyle(el.querySelector('.popup-dot')!).boxShadow };
      });
      expect(leader.core!.width).toBe(1);
      expect(leader.halo!.width).toBeGreaterThan(leader.core!.width);
      expect(leader.core!.stroke).toBe('rgb(8, 106, 113)');
      expect(leader.halo!.stroke).toBe('rgb(255, 255, 255)');
      expect(leader.halo!.at).toEqual(leader.core!.at);
      expect(leader.ring).toContain('rgb(255, 255, 255)');

      // A train stands at this edge: the floor in front of it must still select the platform. A platform has no
      // popover (redesign 1.4): the collapsed station panel opens on Stasiun with the platform's row selected.
      await clickScene(page, screenPoint(page, PRESETS.platform, PERON_AIM.platform2Floor));
      await expect(popup(page, 'platform:2')).toHaveCount(1);
      await expect(page.getByRole('tab', { name: /^Stasiun/ })).toHaveAttribute('aria-selected', 'true');
      expect(await readPlatformRow(page, 2)).toEqual(platformRow(state.platforms.find((p) => p.track === 2)!));
      await expect(page.locator(SELECTED)).toHaveCount(2);

      await clickPeronEscalator(page);
      await expect(popup(page, 'facility:ESC-P3').locator('.popup-title')).toHaveText('Eskalator 3, peron');
      await expect(popup(page, 'train:TS-13')).toHaveCount(1);
      // A facility picked in 3D reveals its own row (owner decision 1.5); the platform stays selected on Stasiun.
      await expect(page.locator('.panel-row[data-target="facility:ESC-P3"][aria-pressed="true"]')).toHaveCount(1);
      await page.getByRole('tab', { name: /^Stasiun/ }).click();
      await expect(popup(page, 'platform:2')).toHaveCount(1);
      await expect(page.locator(SELECTED)).toHaveCount(3);
      expect((await readPopup(page, 'facility:ESC-P3')).rows).toEqual({
        Jenis: 'Eskalator',
        Status: 'Beroperasi',
        Insiden: 'Tidak ada',
      });
      await drawnShot(page, testInfo, 'platform-takes-no-slot');

      await page.keyboard.press('Escape');
      await expect(popup(page, 'facility:ESC-P3')).toHaveCount(0);
      await expect(popup(page, 'platform:2')).toHaveCount(1);
      await page.keyboard.press('Escape');
      await expect(popup(page, 'platform:2')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(page.locator(SELECTED)).toHaveCount(0);
    });

    test('gate from the concourse preset', async ({ page }, testInfo) => {
      await serveFixture(page, [snapshotAt('07:16:30')]);
      await openUndrawn(page);
      await goPreset(page, 'concourse');
      const at = await project(page, { kind: 'facility', id: 'GATE-1' });
      expect(at, 'project(GATE-1)').not.toBeNull();
      await clickScene(page, at!);
      await expect(popup(page, 'facility:GATE-1').locator('.popup-title')).toHaveText('Gerbang tiket 1, concourse');
      expect((await readPopup(page, 'facility:GATE-1')).rows).toEqual({
        Jenis: 'Gerbang tiket',
        Status: 'Beroperasi',
        Insiden: 'Tidak ada',
      });
      await drawnShot(page, testInfo, 'gate');
      await page.keyboard.press('Escape');
      await expect(page.locator(SELECTED)).toHaveCount(0);
    });

    test('load changes during boarding without reopening', async ({ page }) => {
      await serveFixture(page, recordingBetween('06:58:15', '06:58:55'));
      await openUndrawn(page, { mockRate: 4 });
      await goPreset(page, 'platform');
      await clickTrain(page, 'TS-11', 2);
      const box = popup(page, 'train:TS-11');
      await expect(box.locator('.popup-title')).toHaveText('Kereta TS-11');

      // The highlight lasts 600 ms, shorter than a slow poll, so it is recorded in the page.
      await box.evaluate((el) => {
        el.setAttribute('data-e2e-opened', 'true');
        new MutationObserver((records) => {
          for (const r of records) {
            const cell = r.target as HTMLElement;
            if (cell.tagName !== 'DD' || cell.getAttribute('data-changed') !== 'true') continue;
            if (cell.previousElementSibling?.textContent === 'Muatan') el.setAttribute('data-e2e-changed', 'true');
          }
        }).observe(el, { subtree: true, attributes: true, attributeFilter: ['data-changed'] });
      });

      const before = await readPopup(page, 'train:TS-11');
      await expect
        .poll(async () => (await readPopup(page, 'train:TS-11')).rows['Muatan'], { timeout: 20_000 })
        .not.toBe(before.rows['Muatan']);
      await expect(box).toHaveAttribute('data-e2e-changed', 'true');
      await expect(box).toHaveAttribute('data-e2e-opened', 'true');

      const after = await readPopup(page, 'train:TS-11');
      for (const seen of [before, after]) {
        const stored = snapshotsDuring(seen.time).map((s) => trainRows(s.trains.find((t) => t.id === 'TS-11')!));
        expect(stored, `popup values at ${seen.time}`).toContainEqual(seen.rows);
      }
    });
  });
}
