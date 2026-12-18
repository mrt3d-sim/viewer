import type { Train } from '../src/contracts/types';
import { PRESETS } from '../src/camera/presets';
import { PSD_BAYS, psdBayCentres, TRACK_Z } from '../src/scene/layout';
import {
  expect,
  goPreset,
  NARROW_VIEWPORTS,
  openViewer,
  pickView,
  serveFixture,
  snapshotAt,
  test,
  VIEWPORTS,
} from './helpers';

// TS-12 on track 1 and TS-11 on track 2.
const BASE = snapshotAt('07:01:30');
const [B, A] = BASE.trains;
/** Both trains stopped at the platform with doors open, held still (a single snapshot replays unchanged). */
const STOPPED = {
  ...BASE,
  trains: [
    { ...A!, track: 1, position_m: 150, state: 'boarding' },
    { ...B!, track: 2, position_m: 150, state: 'doors_open' },
  ] as Train[],
};
const BAYS = psdBayCentres();
/** psd-panel door_opening / 2 and the car's clear doorway / 2 (assets README "Door alignment", "Door leaves"). */
const PSD_HALF_OPENING = 1.0;
const CAR_HALF_DOORWAY = 0.63;

for (const viewport of [...VIEWPORTS, NARROW_VIEWPORTS[0]!]) {
  test(`platform-side train doors open in the PSD bays at ${viewport.width}×${viewport.height}`, async ({ page }, info) => {
    await page.setViewportSize(viewport);
    await serveFixture(page, [STOPPED]);
    await openViewer(page);
    test.skip(
      (await page.evaluate(() => window.__viewer!.assetsMode)) !== 'manifest',
      'placeholder cars have no door leaves (no ../assets/dist)',
    );

    for (const [train, track] of [[A!, 1], [B!, 2]] as const) {
      await expect
        .poll(() => page.evaluate((id) => window.__viewer!.doorLeaves(id).length, train.id), {
          message: `${train.id} opens 4 doors × 6 cars, both leaves each`,
        })
        .toBe(48);
      await expect
        .poll(() => page.evaluate((t) => window.__viewer!.psdSlides(t).map(Math.abs), track))
        .toEqual(Array(PSD_BAYS * 2).fill(1));

      const leaves = await page.evaluate((id) => window.__viewer!.doorLeaves(id), train.id);
      for (const l of leaves) {
        expect(Math.abs(l.slide), l.name).toBeCloseTo(0.63, 3);
        // Platform side: between the screen doors (|z| 4.875) and the track centre.
        expect(Math.abs(l.z), l.name).toBeGreaterThan(4.875);
        expect(Math.abs(l.z), l.name).toBeLessThan(Math.abs(TRACK_Z[track]));
      }
      // Open leaves of one doorway are 1.9 m apart and doorways 5 m: sorted by x, they pair up in order.
      const sorted = [...leaves].sort((a, b) => a.x - b.x);
      const centres = BAYS.map((_, i) => {
        const [a, b] = [sorted[2 * i]!, sorted[2 * i + 1]!];
        expect(a.name.slice(0, -1), 'leaves a and b of one doorway').toBe(b.name.slice(0, -1));
        return (a.x + b.x) / 2;
      });
      expect(centres).toHaveLength(PSD_BAYS);
      centres.forEach((c, i) => {
        expect(Math.abs(c - BAYS[i]!) + CAR_HALF_DOORWAY, `doorway ${i} inside PSD bay ${i}`).toBeLessThanOrEqual(
          PSD_HALF_OPENING,
        );
      });
    }

    // Assets handoff batch 4: the end screens stay see-through and cast no shadow (one per car: 6 of them).
    const glass = await page.evaluate((id) => window.__viewer!.screenGlass(id), A!.id);
    expect(glass).toHaveLength(6);
    for (const g of glass) {
      expect(g).toMatchObject({ transparent: true, depthWrite: false, castShadow: false });
      expect(g.opacity).toBeCloseTo(0.35, 2);
    }

    await goPreset(page, 'platform');
    await page.screenshot({ path: info.outputPath(`doors-${viewport.width}x${viewport.height}.png`) });
  });
}

test('"Dalam kereta" stands in a docked car with its platform-side doors open (decision 138)', async ({ page }, info) => {
  await page.setViewportSize(VIEWPORTS[0]!);
  await serveFixture(page, [STOPPED]);
  await openViewer(page);
  // Placeholder cars (CI, no ../assets/dist) have no door leaves; the view itself works the same.
  if ((await page.evaluate(() => window.__viewer!.assetsMode)) === 'manifest') {
    await expect.poll(() => page.evaluate((id) => window.__viewer!.doorLeaves(id).length, A!.id)).toBeGreaterThan(0);
  }
  await pickView(page, 'train-1');
  const eye = PRESETS['train-1'].eye;
  await expect
    .poll(async () => {
      const at = (await page.evaluate(() => window.__viewer!.camera())).eye;
      return Math.hypot(at[0]! - eye[0], at[1]! - eye[1], at[2]! - eye[2]);
    }, { message: 'camera in the saloon of track 1', timeout: 30_000 })
    .toBeLessThan(0.05);
  // Inside the car body (3.0 m wide around the track centre, below its roof).
  expect(Math.abs(eye[2] - TRACK_Z[1])).toBeLessThan(1.2);
  await page.screenshot({ path: info.outputPath('inside-train.png') });
});

test('"Dalam kereta" is disabled with its reason while no train stands at the platform', async ({ page }) => {
  await serveFixture(page, [{ ...BASE, trains: BASE.trains.map((t) => ({ ...t, state: 'arriving' }) as Train) }]);
  await openViewer(page);
  await page.locator('.cam-tool[aria-keyshortcuts="V"]').click();
  const item = page.locator('.views-menu [data-view="train-1"]');
  await expect(item).toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('.views-menu')).toContainText('Tidak ada kereta yang berhenti dengan pintu terbuka di peron.');
});
