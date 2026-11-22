import type { Page } from '@playwright/test';
import { PRESETS } from '../src/camera/presets';
import type { Alert, Snapshot } from '../src/contracts/types';
import type { Vec3 } from '../src/scene/layout';
import {
  clickEscalator2,
  escalator2MarkerShown,
  expect,
  facilityOutage,
  goPreset,
  holdRequests,
  installDrawSwitch,
  markerSettledAt,
  nextFrames,
  openViewer,
  popup,
  screenPoint,
  serveFixture,
  setDrawing,
  snapshotAt,
  test,
  waitSimTime,
  watchMarker,
  withOutages,
} from './helpers';

test.use({ viewport: { width: 1280, height: 800 } });

test('ESC-P2 outage is marked, announced in both languages and resolved', async ({ page }, testInfo) => {
  // The recording starts from its beginning once the camera is on Peron, so the whole outage is on screen.
  const start = await holdRequests(page, '**/mock/bhi-weekday-am-peak.ndjson');
  // At 60x the outage lasts 7 s and its toast 11 s, so drawing is on for the marker checks only.
  await installDrawSwitch(page);
  await openViewer(page, { mockRate: 60 });
  await setDrawing(page, false);
  await goPreset(page, 'platform');
  await setDrawing(page, true);
  expect(await escalator2MarkerShown(page), 'no marker before the incident').toBe(false);
  await setDrawing(page, false);
  start();
  await waitSimTime(page, '07:05:00');
  const toast = page.locator('.toast');
  await expect(toast.locator('.toast-text')).toHaveText('Eskalator 2, peron tidak beroperasi');
  await setDrawing(page, true);
  await expect.poll(() => escalator2MarkerShown(page), { message: 'marker visible', timeout: 10_000 }).toBe(true);
  await setDrawing(page, false);

  await page.getByRole('radio', { name: 'English', exact: true }).click();
  await expect(toast.locator('.toast-text')).toHaveText('Escalator 2, platform out of service');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');

  await waitSimTime(page, '07:12:00');
  await expect(toast.getByText('Resolved', { exact: true })).toBeVisible();
  await setDrawing(page, true);
  const clearedDrawnAt = Date.now();
  await watchMarker(page);
  await expect
    .poll(() => markerSettledAt(page, false, clearedDrawnAt), { message: 'marker gone on consecutive frames', timeout: 10_000 })
    .not.toBeNull();
  expect(await escalator2MarkerShown(page), 'marker gone from the screen').toBe(false);
  await page.screenshot({ path: testInfo.outputPath('resolved.png') });
  await setDrawing(page, false);
  await expect(toast).toHaveCount(0, { timeout: 15_000 });
});

test('outage marker and facility popup follow the data', async ({ page }, testInfo) => {
  const base = snapshotAt('07:16:30');
  const alert = facilityOutage('ESC-P2', 'warning', 2);
  const incident = {
    id: alert.incident_id,
    type: 'facility_out_of_service',
    facility_id: 'ESC-P2',
    started_at: alert.raised_at,
  } as Snapshot['incidents'][number];
  const release = await serveFixture(page, [{ ...withOutages(base, [alert]), incidents: [incident] }], true);
  await installDrawSwitch(page);
  await openViewer(page);
  await setDrawing(page, false);
  await goPreset(page, 'platform');
  await setDrawing(page, true);
  expect(await escalator2MarkerShown(page), 'no marker before the data').toBe(false);
  await watchMarker(page);
  const releasedAt = Date.now();
  release();
  await expect
    .poll(() => markerSettledAt(page, true, releasedAt), { message: 'marker visible on consecutive frames', timeout: 10_000 })
    .not.toBeNull();
  expect(await escalator2MarkerShown(page), 'marker on the screen').toBe(true);
  await setDrawing(page, false);
  await clickEscalator2(page);
  const box = popup(page, 'facility:ESC-P2');
  await expect(box).toContainText('Tidak beroperasi');
  await expect(box).toContainText('inc-902 · Eskalator 2, peron tidak beroperasi');
  await setDrawing(page, true);
  await page.screenshot({ path: testInfo.outputPath('marker-and-popup.png') });
});

test('critical, warning and info toasts read by icon and word; info expires', async ({ page }, testInfo) => {
  const info: Alert = {
    id: 'alr-903',
    key: 'alert.train_delayed',
    params: { train_id: 'TS-14', delay_minutes: '3' },
    severity: 'info',
    subject: { kind: 'train', id: 'TS-14' },
    raised_at: '07:16:00',
  };
  const outages = [facilityOutage('LFT-1', 'critical', 1), facilityOutage('ESC-P2', 'warning', 2)];
  const state = withOutages(snapshotAt('07:16:30'), outages);
  // Held, so that the 6 s of the info toast do not run out behind the loading screen.
  const release = await serveFixture(page, [{ ...state, alerts: [...outages, info] }], true);
  await installDrawSwitch(page);
  await openViewer(page);
  await setDrawing(page, false); // toasts are DOM; a slow canvas would eat those 6 s
  await page.evaluate(() => {
    const seen = { at: 0, gone: 0 };
    Object.assign(window, { __infoToast: seen });
    new MutationObserver(() => {
      const shown = document.querySelector('.toast[data-severity="info"]') !== null;
      if (shown && !seen.at) seen.at = performance.now();
      if (!shown && seen.at && !seen.gone) seen.gone = performance.now();
    }).observe(document.querySelector('.toast-stack')!, { childList: true, subtree: true });
  });
  release();

  // Info first: it is the one that goes away.
  const cases = [
    { severity: 'info', role: 'status', icon: 'info', word: 'Info' },
    { severity: 'critical', role: 'alert', icon: 'octagon-alert', word: 'Kritis' },
    { severity: 'warning', role: 'status', icon: 'triangle-alert', word: 'Peringatan' },
  ];
  for (const c of cases) {
    const toast = page.locator(`.toast[data-severity="${c.severity}"]`);
    await expect(toast).toBeInViewport({ ratio: 1 });
    await expect(toast).toHaveAttribute('role', c.role);
    await expect(toast.locator(`svg.lucide-${c.icon}`)).toBeVisible();
    await expect(toast.locator('.toast-meta')).toContainText(c.word);
  }
  await page.screenshot({ path: testInfo.outputPath('toasts.png') });

  await expect(page.locator('.toast[data-severity="info"]')).toHaveCount(0, { timeout: 20_000 });
  const seen = await page.evaluate(() => (window as unknown as { __infoToast: { at: number; gone: number } }).__infoToast);
  expect(seen.gone - seen.at, 'info toast lifetime').toBeGreaterThan(5500);
  await expect(page.locator('.toast')).toHaveCount(2);
});

type Side = 1 | -1;

/** One crop over the lower steps of the given escalators, seen from Peron. */
function stepsShot(page: Page, ...sides: Side[]): Promise<string> {
  const centres = sides.map((side) => screenPoint(page, PRESETS.platform, [-33.5, 1.35, 1.6 * side] as Vec3));
  const xs = centres.map((c) => c.x);
  const ys = centres.map((c) => c.y);
  const x = Math.min(...xs) - 35;
  const y = Math.min(...ys) - 35;
  return page
    .screenshot({ clip: { x, y, width: Math.max(...xs) + 35 - x, height: Math.max(...ys) + 35 - y }, scale: 'css' })
    .then((b) => b.toString('base64'));
}

async function expectStepsMove(page: Page, side: Side): Promise<void> {
  const first = await stepsShot(page, side);
  await expect.poll(() => stepsShot(page, side), { message: 'steps move', timeout: 10_000 }).not.toBe(first);
}

/** Several escalators share one screenshot per check: on CI each screenshot costs seconds. */
async function expectStepsStill(page: Page, ...sides: Side[]): Promise<void> {
  const first = await stepsShot(page, ...sides);
  for (let i = 0; i < 4; i++) {
    await page.waitForTimeout(230);
    await nextFrames(page, 2);
    expect(await stepsShot(page, ...sides), 'steps are still').toBe(first);
  }
}

/** Loads and flies to Peron, drawing only once the camera is there. */
async function openOnPeron(page: Page): Promise<void> {
  await installDrawSwitch(page);
  await openViewer(page);
  await setDrawing(page, false);
  await goPreset(page, 'platform');
  await setDrawing(page, true);
}

test('steps move in service and stop during an outage', async ({ page }) => {
  await serveFixture(page, [withOutages(snapshotAt('07:16:30'), [facilityOutage('ESC-P2', 'info', 2)])]);
  await openOnPeron(page);
  await page.waitForTimeout(800); // the marker's glow rises for 400 ms
  await expectStepsMove(page, -1);
  await expectStepsStill(page, 1);
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('escalator steps stand still', async ({ page }) => {
    await serveFixture(page, [snapshotAt('07:16:30')]);
    await openOnPeron(page);
    await expect(page.locator('.camera-crossfade')).toHaveAttribute('width', '0');
    await nextFrames(page, 3);
    await expectStepsStill(page, -1, 1);
  });
});
