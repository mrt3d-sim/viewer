import type { Page } from '@playwright/test';
import { FLY_IN_START, PRESETS } from '../src/camera/presets';
import { FACILITY_BOXES } from '../src/scene/layout';
import {
  clickScene,
  distance,
  expect,
  facilityOutage,
  gotoViewer,
  LANDED_PX,
  MOBILE_VIEWPORT,
  openViewer,
  popup,
  project,
  recordingBetween,
  screenPoint,
  SELECTED,
  serveFixture,
  settleViewOffset,
  snapshotAt,
  test,
  waitHooks,
  waitLanded,
  waitLandedOn,
  waitScene,
  waitSimTime,
  withOutages,
  type Target,
} from './helpers';

/** `?focus=<id>`: the dashboard's "Lihat di 3D" opens the viewer with it. */
const AT = '07:16:30';
const TRAIN = snapshotAt(AT).trains[0]!.id;

/** The target holds still near the middle of the scene: framed from FRAME_M away. */
async function waitFramed(page: Page, target: Target): Promise<void> {
  const { width, height } = page.viewportSize()!;
  let last = null as Awaited<ReturnType<typeof project>>;
  await expect
    .poll(
      async () => {
        const p = await project(page, target);
        const still = distance(p, last) <= LANDED_PX;
        last = p;
        return still && p !== null && Math.abs(p.x - width / 2) < width * 0.15 && Math.abs(p.y - height / 2) < height * 0.25;
      },
      { message: `${target.kind} framed`, timeout: 30_000, intervals: [250] },
    )
    .toBe(true);
}

test.describe('1440x900', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('a facility: the fly-in goes to its view and its popover is open', async ({ page }) => {
    await serveFixture(page, [snapshotAt(AT)]);
    await openViewer(page, { focus: 'ESC-P2' });
    await waitLandedOn(page, 'incident', 'ESC-P2');
    await expect(popup(page, 'facility:ESC-P2')).toBeVisible();
    await expect(page.locator(SELECTED)).toHaveCount(1);
    // Once: the next view is the user's, and Esc closes the popover as always.
    await page.keyboard.press('1');
    await waitLanded(page, 'overview');
    await page.keyboard.press('Escape');
    await expect(page.locator(SELECTED)).toHaveCount(0);
  });

  for (const id of ['LFT-2', 'STR-C3']) {
    test(`${id}: a facility without a view of its own is framed, named and clickable where it is drawn`, async ({ page }) => {
      await page.addInitScript(() => localStorage.setItem('panel', 'open'));
      await serveFixture(page, [withOutages(snapshotAt(AT), [facilityOutage(id, 'warning', 1)])]);
      await openViewer(page, { focus: id });
      const name = id === 'LFT-2' ? 'Lift 2, concourse' : 'Tangga 3, concourse';
      const card = popup(page, `facility:${id}`);
      await expect(card.locator('.popup-title')).toHaveText(name);
      await expect(card).toContainText('Tidak beroperasi');
      await waitFramed(page, { kind: 'facility', id });
      const row = page.locator(`.panel-row[data-target="facility:${id}"]`);
      await expect(row).toHaveAttribute('aria-pressed', 'true');
      await expect(row).toContainText(name);
      // Closed and picked again in the scene, on its own pick volume.
      await page.keyboard.press('Escape');
      await expect(page.locator(SELECTED)).toHaveCount(0);
      await settleViewOffset(page);
      await clickScene(page, (await project(page, { kind: 'facility', id }))!);
      await expect(card.locator('.popup-title')).toHaveText(name);
    });
  }

  test('a train: framed with its popover, and its row shows in the open panel', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('panel', 'open'));
    await serveFixture(page, [snapshotAt(AT)]);
    await openViewer(page, { focus: TRAIN });
    await expect(popup(page, `train:${TRAIN}`)).toBeVisible();
    await expect(page.locator(`.panel-row[data-target="train:${TRAIN}"]`)).toHaveAttribute('aria-pressed', 'true');
    await waitFramed(page, { kind: 'train', id: TRAIN });
  });

  for (const [what, id] of [
    ['an unknown', 'ESC-P9'],
    ['a malformed', '<img src=x onerror=alert(1)>'],
  ] as const) {
    test(`${what} id is ignored: normal start`, async ({ page }) => {
      await serveFixture(page, [snapshotAt(AT)]);
      await openViewer(page, { focus: id });
      await waitLanded(page, 'overview');
      await expect(page.locator(SELECTED)).toHaveCount(0);
    });
  }

  test('a train that is not in the station yet is ignored: normal start', async ({ page }) => {
    const messages = recordingBetween('06:55:00', '07:16:30');
    const first = new Set(messages[0]!.type === 'snapshot' ? messages[0]!.trains.map((t) => t.id) : []);
    const late = messages.find((m) => m.type === 'delta' && m.trains?.some((t) => !first.has(t.id)))!;
    const id = late.trains!.find((t) => !first.has(t.id))!.id;
    await serveFixture(page, messages);
    await openViewer(page, { focus: id });
    await waitLanded(page, 'overview');
    expect((await page.evaluate(() => window.__viewer!.simTime()))! < late.sim_time, 'the train has not arrived yet').toBe(true);
    await expect(page.locator(SELECTED)).toHaveCount(0);
  });

  test('data that arrives after the loading screen still gets the focus', async ({ page }) => {
    const release = await serveFixture(page, [snapshotAt(AT)], true);
    await openViewer(page, { focus: TRAIN });
    await waitLanded(page, 'overview');
    await expect(page.locator(SELECTED)).toHaveCount(0);
    release();
    await waitSimTime(page, AT);
    await expect(popup(page, `train:${TRAIN}`)).toBeVisible();
    await waitFramed(page, { kind: 'train', id: TRAIN });
  });
});

test.describe('reduced motion', () => {
  test.use({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });

  test('one cut from the start pose to the focus, never through the overview', async ({ page }) => {
    await serveFixture(page, [snapshotAt(AT)]);
    await gotoViewer(page, { focus: 'ESC-P2' });
    await waitHooks(page);
    await page.evaluate(() => {
      const points: { x: number; y: number }[] = [];
      Object.assign(window, { __focusPoints: points });
      const step = () => {
        const p = window.__viewer?.project({ kind: 'facility', id: 'ESC-P2' });
        if (p) points.push(p);
        requestAnimationFrame(step);
      };
      step();
    });
    await waitScene(page);
    await waitLandedOn(page, 'incident', 'ESC-P2');
    await expect(popup(page, 'facility:ESC-P2')).toBeVisible();
    const points = await page.evaluate(() => (window as unknown as { __focusPoints: { x: number; y: number }[] }).__focusPoints);
    const centre = FACILITY_BOXES['ESC-P2'].centre;
    const ends = [screenPoint(page, FLY_IN_START, centre), screenPoint(page, PRESETS.incident, centre)];
    for (const p of points) expect(Math.min(...ends.map((e) => distance(p, e))), 'no frame in between').toBeLessThanOrEqual(LANDED_PX);
  });
});

test.describe('390x844', () => {
  test.use({ viewport: MOBILE_VIEWPORT, hasTouch: true });

  test('the sheet stays at peek and the popover is on screen above it', async ({ page }) => {
    await serveFixture(page, [snapshotAt(AT)]);
    await openViewer(page, { focus: 'ESC-P2' });
    await waitLandedOn(page, 'incident', 'ESC-P2');
    const sheet = page.locator('.bottom-sheet');
    await expect(sheet).toHaveAttribute('data-snap', 'peek');
    await expect(popup(page, 'facility:ESC-P2')).toHaveAttribute('data-placed', 'true');
    const top = (await sheet.boundingBox())!.y;
    await expect
      .poll(async () => {
        const b = (await popup(page, 'facility:ESC-P2').locator('.popup-box').boundingBox())!;
        return b.x >= 0 && b.x + b.width <= MOBILE_VIEWPORT.width && b.y >= 0 && b.y + b.height <= top;
      })
      .toBe(true);
  });
});
