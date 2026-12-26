import { PRESETS } from '../src/camera/presets';
import type { Platform, Train } from '../src/contracts/types';
import type { Vec3 } from '../src/scene/layout';
import type { Page, TestInfo } from '@playwright/test';
import {
  SELECTED,
  cameraEye,
  catalog,
  clickPeronEscalator,
  clickScene,
  clickTrain,
  drawFrames,
  expect,
  goPreset,
  installDrawSwitch,
  nextFrames,
  openViewer,
  PERON_AIM,
  popup,
  project,
  recordingBetween,
  screenPoint,
  serveFixture,
  settleViewOffset,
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

test('a click on a gate of the side exit opens nothing, though the lift stands behind it', async ({ page }) => {
  await openUndrawn(page);
  // From the passage.
  const pose = { eye: [-9, 9, -9.2] as Vec3, target: [6.9, 9.2, 0] as Vec3 };
  await page.evaluate((p) => window.__viewer!.look(p), pose);
  await expect.poll(() => cameraEye(page)).toEqual(pose.eye);
  await settleViewOffset(page);
  await clickScene(page, screenPoint(page, pose, [6.9, 8.2, 0]));
  await nextFrames(page, 2);
  await expect(page.locator(SELECTED)).toHaveCount(0);
  // Over the gates the line to the lift is free.
  await clickScene(page, screenPoint(page, pose, [6.9, 10.4, 0]));
  await expect(popup(page, 'facility:LFT-1')).toHaveCount(1);
});

for (const viewport of VIEWPORTS) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test('train, platform and escalator from Peron; a platform takes no popover slot', async ({ page }, testInfo) => {
      const state = snapshotAt('07:14:00');
      await serveFixture(page, [state]);
      await openUndrawn(page);
      await goPreset(page, 'platform');

      // TS-14 stands at track 1, beside platform 1.
      const train = state.trains.find((t) => t.id === 'TS-14')!;
      await clickTrain(page, train.id);
      await expect(popup(page, 'train:TS-14').locator('.popup-title')).toHaveText('Kereta TS-14');
      expect((await readPopup(page, 'train:TS-14')).rows).toEqual(trainRows(train));
      await drawnShot(page, testInfo, 'train');

      // V5: the 1 px teal leader rides on a --surface halo along the same path, and the dot has the same ring.
      // The tracker writes the line on the next frame after the popup mounts.
      await expect
        .poll(() => popup(page, 'train:TS-14').evaluate((el) => Array.from(el.querySelectorAll('line')).every((l) => l.hasAttribute('x1'))))
        .toBe(true);
      const leader = await popup(page, 'train:TS-14').evaluate((el) => {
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
      await clickScene(page, screenPoint(page, PRESETS.platform, PERON_AIM.platform1Floor));
      await expect(popup(page, 'platform:1')).toHaveCount(1);
      await expect(page.getByRole('tab', { name: /^Stasiun/ })).toHaveAttribute('aria-selected', 'true');
      expect(await readPlatformRow(page, 1)).toEqual(platformRow(state.platforms.find((p) => p.track === 1)!));
      await expect(page.locator(SELECTED)).toHaveCount(2);

      await clickPeronEscalator(page);
      await expect(popup(page, 'facility:ESC-P1').locator('.popup-title')).toHaveText('Eskalator 1, peron');
      await expect(popup(page, 'train:TS-14')).toHaveCount(1);
      // A facility picked in 3D reveals its own row (owner decision 1.5); the platform stays selected on Stasiun.
      await expect(page.locator('.panel-row[data-target="facility:ESC-P1"][aria-pressed="true"]')).toHaveCount(1);
      await page.getByRole('tab', { name: /^Stasiun/ }).click();
      await expect(popup(page, 'platform:1')).toHaveCount(1);
      await expect(page.locator(SELECTED)).toHaveCount(3);
      expect((await readPopup(page, 'facility:ESC-P1')).rows).toEqual({
        Jenis: 'Eskalator',
        Status: 'Beroperasi',
        Insiden: 'Tidak ada',
      });
      await drawnShot(page, testInfo, 'platform-takes-no-slot');

      await page.keyboard.press('Escape');
      await expect(popup(page, 'facility:ESC-P1')).toHaveCount(0);
      await expect(popup(page, 'platform:1')).toHaveCount(1);
      await page.keyboard.press('Escape');
      await expect(popup(page, 'platform:1')).toHaveCount(0);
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
      await serveFixture(page, recordingBetween('07:03:26', '07:04:06'));
      await openUndrawn(page, { mockRate: 4 });
      await goPreset(page, 'platform');
      await clickTrain(page, 'TS-12');
      const box = popup(page, 'train:TS-12');
      await expect(box.locator('.popup-title')).toHaveText('Kereta TS-12');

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

      const before = await readPopup(page, 'train:TS-12');
      await expect
        .poll(async () => (await readPopup(page, 'train:TS-12')).rows['Muatan'], { timeout: 20_000 })
        .not.toBe(before.rows['Muatan']);
      await expect(box).toHaveAttribute('data-e2e-changed', 'true');
      await expect(box).toHaveAttribute('data-e2e-opened', 'true');

      const after = await readPopup(page, 'train:TS-12');
      for (const seen of [before, after]) {
        const stored = snapshotsDuring(seen.time).map((s) => trainRows(s.trains.find((t) => t.id === 'TS-12')!));
        expect(stored, `popup values at ${seen.time}`).toContainEqual(seen.rows);
      }
    });
  });
}

test('a click on the security check opens nothing, though the gates stand behind it', async ({ page }) => {
  await openUndrawn(page);
  const gate: Vec3 = [-35.8, 8.8, -4.4];
  const clickGateFrom = async (eye: Vec3): Promise<void> => {
    const pose = { eye, target: gate };
    await page.evaluate((p) => window.__viewer!.look(p), pose);
    await expect.poll(() => cameraEye(page)).toEqual(eye);
    await settleViewOffset(page);
    await clickScene(page, screenPoint(page, pose, gate));
  };
  await clickGateFrom([-40, 9.2, -4.2]);
  await expect(popup(page, 'facility:GATE-1')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator(SELECTED)).toHaveCount(0);
  // From here the machine stands before that gate.
  await clickGateFrom([-48.8, 9.2, -3.9]);
  await nextFrames(page, 2);
  await expect(page.locator(SELECTED)).toHaveCount(0);
});
