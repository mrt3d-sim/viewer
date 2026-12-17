import type { Page } from '@playwright/test';
import { PRESETS } from '../src/camera/presets';
import type { Alert, Snapshot } from '../src/contracts/types';
import type { Vec3 } from '../src/scene/layout';
import {
  clickPeronEscalator,
  drawFrames,
  escalatorMarkerSample,
  escalatorMarkerShown,
  expect,
  facilityOutage,
  goMoreView,
  viewItem,
  goPreset,
  holdRequests,
  installDrawSwitch,
  markerSettledAt,
  nextFrames,
  openViewer,
  PERON_ESCALATOR,
  popup,
  recordingBetween,
  screenPoint,
  serveFixture,
  simTime,
  SETTLED_FRAMES,
  snapshotAt,
  stopDrawing,
  test,
  waitLandedOn,
  waitSimTime,
  watchMarker,
  withOutages,
} from './helpers';

const DAY_MS = 24 * 60 * 60 * 1000;

test.use({ viewport: { width: 1280, height: 800 } });

type Marked = 'ESC-P2' | 'ESC-P3';

/** Whether the marker is on screen in a frame drawn now. */
async function markerOnScreen(page: Page, id: Marked = 'ESC-P2'): Promise<boolean> {
  await drawFrames(page);
  return escalatorMarkerShown(page, id);
}

/** Draws consecutive frames until they agree on the marker. */
async function expectMarkerSettled(page: Page, shown: boolean, since: number, id: Marked = 'ESC-P2'): Promise<void> {
  await expect
    .poll(
      async () => {
        await drawFrames(page, SETTLED_FRAMES);
        return markerSettledAt(page, shown, since, id);
      },
      { message: `marker ${shown ? 'visible' : 'gone'} on consecutive frames`, timeout: 10_000 },
    )
    .not.toBeNull();
}

test('ESC-P2 outage is marked, announced in both languages and resolved', async ({ page }, testInfo) => {
  // The recording starts from its beginning once the camera is in place, so the whole outage is on screen.
  const start = await holdRequests(page, '**/mock/bhi-weekday-am-peak.ndjson');
  // At 60x the outage lasts 7 s and its toast 11 s, so drawing is on for the marker checks only.
  await installDrawSwitch(page);
  await openViewer(page, { mockRate: 60 });
  await stopDrawing(page);
  await goMoreView(page, 'incident', 'ESC-P2');
  expect(await markerOnScreen(page), 'no marker before the incident').toBe(false);
  await goPreset(page, 'platform');
  start();
  await waitSimTime(page, '07:05:00');
  const toast = page.locator('.toast');
  await expect(toast.locator('.toast-text')).toHaveText('Eskalator 2, peron tidak beroperasi');
  // The alert flies to the Insiden view, which the views menu then checks.
  await toast.getByRole('button', { name: 'Eskalator 2, peron tidak beroperasi' }).click();
  await waitLandedOn(page, 'incident', 'ESC-P2');
  await page.getByRole('button', { name: 'Tampilan', exact: true }).click();
  await expect(viewItem(page, 'incident')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('menuitem', { name: 'Ke insiden aktif' })).not.toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');
  await expect.poll(() => markerOnScreen(page), { message: 'marker visible', timeout: 10_000 }).toBe(true);

  await page.getByRole('button', { name: 'Bahasa: Bahasa Indonesia' }).click();
  await page.getByRole('menuitemradio', { name: 'English', exact: true }).click();
  await expect(toast.locator('.toast-text')).toHaveText('Escalator 2, platform out of service');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');

  await waitSimTime(page, '07:12:00');
  await expect(toast.getByText('Resolved', { exact: true })).toBeVisible();
  const clearedDrawnAt = Date.now();
  await watchMarker(page);
  await expectMarkerSettled(page, false, clearedDrawnAt);
  expect(await escalatorMarkerShown(page), 'marker gone from the screen').toBe(false);
  await page.screenshot({ path: testInfo.outputPath('resolved.png') });
  await expect(toast).toHaveCount(0, { timeout: 15_000 });
});

// On the escalator Peron faces (ESC-P2 is behind group 1 there since layout v2), so its popup opens by a click.
test('outage marker and facility popup follow the data', async ({ page }, testInfo) => {
  const base = snapshotAt('07:16:30');
  const alert = facilityOutage(PERON_ESCALATOR, 'warning', 2);
  const incident = {
    id: alert.incident_id,
    type: 'facility_out_of_service',
    facility_id: PERON_ESCALATOR,
    started_at: alert.raised_at,
  } as Snapshot['incidents'][number];
  const release = await serveFixture(page, [{ ...withOutages(base, [alert]), incidents: [incident] }], true);
  await installDrawSwitch(page);
  await openViewer(page);
  await stopDrawing(page);
  await goPreset(page, 'platform');
  expect(await markerOnScreen(page, PERON_ESCALATOR), 'no marker before the data').toBe(false);
  await watchMarker(page, PERON_ESCALATOR);
  const releasedAt = Date.now();
  release();
  await expectMarkerSettled(page, true, releasedAt, PERON_ESCALATOR);
  expect(await escalatorMarkerShown(page, PERON_ESCALATOR), 'marker on the screen').toBe(true);
  await clickPeronEscalator(page);
  const box = popup(page, `facility:${PERON_ESCALATOR}`);
  await expect(box).toContainText('Tidak beroperasi');
  await expect(box).toContainText('inc-902 · Eskalator 3, peron tidak beroperasi');
  await drawFrames(page);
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
  await stopDrawing(page); // toasts are DOM; a slow canvas would eat those 6 s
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

/** Lower steps seen from Peron: ESC-P1 (−1) beside the screen doors and ESC-P3 (1) in front of it. */
const LOWER_STEPS: Record<Side, Vec3> = { [-1]: [-39, 0.9, -2.4], 1: [-36, 1.0, -0.4] };

/** One crop over the lower steps of the given escalators in a frame drawn now, seen from Peron. */
async function stepsShot(page: Page, ...sides: Side[]): Promise<string> {
  await drawFrames(page);
  const centres = sides.map((side) => screenPoint(page, PRESETS.platform, LOWER_STEPS[side]));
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

/** Loads and flies to Peron; from then on a frame is drawn for each check. */
async function openOnPeron(page: Page): Promise<void> {
  await installDrawSwitch(page);
  await openViewer(page);
  await stopDrawing(page);
  await goPreset(page, 'platform');
}

test('steps move in service and stop during an outage', async ({ page }) => {
  await serveFixture(page, [withOutages(snapshotAt('07:16:30'), [facilityOutage('ESC-P1', 'info', 2)])]);
  await openOnPeron(page);
  const phase = (id: string) => page.evaluate((i) => window.__viewer!.stepPhase(i), id);
  const stopped = await phase('ESC-P1');
  const running = await phase('ESC-P3');
  expect(stopped, 'ESC-P1 has instanced steps').not.toBeNull();
  await expect.poll(() => phase('ESC-P3'), { message: 'ESC-P3 steps advance' }).not.toBe(running);
  expect(await phase('ESC-P1'), 'ESC-P1 steps stand still').toBe(stopped);
  await page.waitForTimeout(800); // the marker's glow rises for 400 ms
  await expectStepsMove(page, 1);
  await expectStepsStill(page, -1);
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

test('the first outage draws without compiling a shader program (NFR-01)', async ({ page }) => {
  await page.addInitScript(() => {
    const links: string[] = [];
    Object.assign(window, { __links: links });
    const link = WebGL2RenderingContext.prototype.linkProgram;
    WebGL2RenderingContext.prototype.linkProgram = function (program: WebGLProgram) {
      links.push(window.__viewer?.simTime() ?? '');
      link.call(this, program);
    };
  });
  const links = () => page.evaluate(() => (window as unknown as { __links: string[] }).__links);
  // Held until the camera is on the incident view, so the baseline is taken before the outage however slow the load. The
  // outage arrives as a delta and then lasts, so the check does not race its end at 07:12.
  const recording = recordingBetween('06:55:00', '07:05:00');
  const last = recording.at(-1)!;
  const lasting: Snapshot = {
    ...snapshotAt('07:05:00'),
    seq: last.seq + 1,
    emitted_at: new Date(Date.parse(last.emitted_at) + DAY_MS).toISOString(),
  };
  const start = await serveFixture(page, [...recording, lasting], true);
  // Draw calls are skipped and frames drawn on demand (programs still link as the scene renders): with every
  // frame drawn, CI's software renderer queues them and one screenshot can wait over 10 s.
  await installDrawSwitch(page);
  await openViewer(page, { mockRate: 60 });
  await stopDrawing(page);
  await goMoreView(page, 'incident', 'ESC-P2');
  expect(await simTime(page), 'held before the outage').not.toMatch(/^07:(0[5-9]|[1-5])/);
  start();
  await waitSimTime(page, '07:05:00');
  // Logged so that a failure on CI's software renderer shows what each sample saw and how long it took.
  const sample = async (): Promise<boolean> => {
    const t0 = Date.now();
    await drawFrames(page);
    const { shown, colours } = await escalatorMarkerSample(page);
    console.log(`marker sample at ${await simTime(page)} in ${Date.now() - t0} ms: ${shown} ${JSON.stringify(colours)}`);
    return shown;
  };
  await expect.poll(sample, { message: 'marker drawn', timeout: 10_000 }).toBe(true);
  // Trains and crowd may compile when the held recording starts; the outage itself must not.
  expect((await links()).filter((t) => t >= '07:05:00'), 'programs linked once the outage began').toEqual([]);
});
