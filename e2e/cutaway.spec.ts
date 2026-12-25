import type { Page } from '@playwright/test';
import { PRESETS } from '../src/camera/presets';
import type { Snapshot, Train } from '../src/contracts/types';
import { CROWD_FULL, crowdSlots } from '../src/crowd/crowdMath';
import { FACILITY_BOXES, gateCabinets, TRACK_Z, type Vec3 } from '../src/scene/layout';
import {
  SELECTED,
  clickScene,
  distance,
  drawFrames,
  escalatorMarkerShown,
  expect,
  facilityOutage,
  goMoreView,
  settleViewOffset,
  syncViewOffset,
  goPreset,
  gotoViewer,
  installDrawSwitch,
  LANDED_PX,
  LANDMARK,
  landmarkAt,
  nextFrames,
  onScene,
  openViewer,
  PERON_AIM,
  pixelsOf,
  popup,
  pickView,
  pressPreset,
  project,
  screenPoint,
  serveFixture,
  snapshotAt,
  stopDrawing,
  test,
  VIEWPORTS,
  waitLanded,
  withOutages,
  type Point,
  type PillPreset,
} from './helpers';

const { overview } = PRESETS;

const BASE = snapshotAt('06:58:30');
/** Nothing that moves, and nothing out of service. */
const EMPTY: Snapshot = {
  ...BASE,
  trains: [],
  platforms: BASE.platforms.map((p) => ({ ...p, waiting: 0, occupancy: 0, crowd_level: 'normal' })),
  alerts: [],
  incidents: [],
};
/** A train standing on each track and a full, still green, platform on both sides. */
const BUSY: Snapshot = {
  ...EMPTY,
  trains: [BASE, snapshotAt('07:04:30')].flatMap((s) => s.trains.filter((t) => t.position_m === 150)) as Train[],
  platforms: EMPTY.platforms.map((p) => ({ ...p, occupancy: 1 })),
};
const BUSY_WITH_OUTAGES = withOutages(
  BUSY,
  (['GATE-1', 'GATE-2', 'STR-C2'] as const).map((id, i) => facilityOutage(id, 'info', i + 1)),
);

/** Both trains centred at x 150, 6.8 m past the north end wall (143.2): 53.2 m of each is drawn. */
const AT_END_WALL: Snapshot = { ...EMPTY, trains: BUSY.trains.map((t) => ({ ...t, position_m: 0 })) };

const HOUR_MS = 3_600_000;
const EPOCH = Date.parse('2026-01-01T00:00:00Z');

/** Serves the states an hour apart, so each shows until `advance`. */
async function serveStates(page: Page, states: Snapshot[]): Promise<void> {
  await page.clock.install({ time: EPOCH });
  const timeline = [...states, states.at(-1)!].map((state, i) => ({
    ...state,
    seq: i + 1,
    emitted_at: new Date(EPOCH + i * HOUR_MS).toISOString(),
  }));
  await serveFixture(page, timeline);
}

/** Shows the next state; an outage's glow has then risen (400 ms). */
async function advance(page: Page): Promise<void> {
  await page.clock.fastForward(HOUR_MS);
  await page.waitForTimeout(500);
  await nextFrames(page, 3);
}

/** waitLanded is satisfied a few frames before the flight ends; the last frame writes the pose exactly. */
async function waitFlightOver(page: Page, preset: PillPreset): Promise<void> {
  const end = landmarkAt(page, preset);
  await expect
    .poll(async () => distance(await project(page, { kind: 'facility', id: LANDMARK[preset] }), end), {
      message: `the flight to ${preset} is over`,
      timeout: 30_000,
    })
    .toBeLessThan(1e-6);
  await nextFrames(page, 2);
}

async function land(page: Page, preset: PillPreset): Promise<void> {
  await goPreset(page, preset);
  await waitFlightOver(page, preset);
}

async function openOverview(page: Page): Promise<void> {
  await installDrawSwitch(page);
  await openViewer(page);
  await stopDrawing(page);
  await waitLanded(page, 'overview');
  await waitFlightOver(page, 'overview');
}

async function drawnShot(page: Page, path?: string): Promise<Buffer> {
  await drawFrames(page);
  return page.screenshot(path ? { path, scale: 'css' } : { scale: 'css' });
}

/** How far each point's colour moved between two screenshots (largest channel). */
async function changes(page: Page, before: Buffer, after: Buffer, points: Point[]): Promise<number[]> {
  const whole = { x: 0, y: 0, ...page.viewportSize()! };
  const [a, b] = [await pixelsOf(page, before, points, whole), await pixelsOf(page, after, points, whole)];
  return a.map((rgb, i) => Math.max(...rgb.map((v, c) => Math.abs(v - b[i]![c]!))));
}

type Shade = 'green' | 'red' | 'dark';
type Area = { x: number; y: number; width: number; height: number };

/** Pixels of a shade in part of a screenshot. */
async function countShade(page: Page, png: Buffer, shade: Shade, area: Area): Promise<number> {
  return page.evaluate(
    async ({ data, wanted, box }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = box.width;
      canvas.height = box.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(image, -box.x, -box.y);
      const rgba = ctx.getImageData(0, 0, box.width, box.height).data;
      let count = 0;
      for (let i = 0; i < rgba.length; i += 4) {
        const [r, g, b] = [rgba[i]!, rgba[i + 1]!, rgba[i + 2]!];
        if (wanted === 'green' && g > r + 15 && g > b + 15) count++;
        if (wanted === 'red' && r > g + 40 && r > b + 40) count++;
        if (wanted === 'dark' && Math.max(r, g, b) < 70) count++;
      }
      return count;
    },
    { data: png.toString('base64'), wanted: shade, box: area },
  );
}

/** Teal (green over red) gained by a full-strength outline edge (#086A71); a dim one (#033236) stays under 50. */
const FULL_EDGE = 100;
/** Teal gained by an edge of any strength, which on the pale overview is all a thin one gains. */
const ANY_EDGE = 20;

/** Pixels that gained an edge of at least `least` (by default full strength) between two screenshots. */
async function countBrightened(page: Page, before: Buffer, after: Buffer, area: Area, least = FULL_EDGE): Promise<number> {
  return page.evaluate(
    async ({ shots, box, least }) => {
      const read = async (data: string) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = box.width;
        canvas.height = box.height;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(image, -box.x, -box.y);
        return ctx.getImageData(0, 0, box.width, box.height).data;
      };
      const [a, b] = [await read(shots[0]!), await read(shots[1]!)];
      // Teal gained: green over red, which the grey interior and the dark cutaway ground both lack.
      const teal = (d: Uint8ClampedArray, i: number) => d[i + 1]! - d[i]!;
      let count = 0;
      for (let i = 0; i < a.length; i += 4) if (teal(b, i) - teal(a, i) >= least) count++;
      return count;
    },
    { shots: [before.toString('base64'), after.toString('base64')], box: area, least },
  );
}

/** The scene between the header and the preset pills. */
function sceneArea(page: Page): Area {
  const { width, height } = page.viewportSize()!;
  return { x: 0, y: 100, width, height: height - 200 };
}

/**
 * Upper body of a stopped train, clear of the gaps between cars. Track 1: its outer half, because behind the middle lies the
 * platform, as pale as the train. Track 2: its south end, the only part that the track 1 train and group 1 do not stand in front of.
 */
const TRAIN_BODY: Record<1 | 2, Vec3[]> = {
  1: [-16, -12, -7, 5, 12, 27].map((x) => [x, 1.9, -7.3]),
  2: [-59, -57, -55, -53, -51, -49].map((x) => [x, 2.5, 5.9]),
};
/** Cabinets off the outage marker. */
const cabinets = (gate: 'GATE-1' | 'GATE-2'): Vec3[] =>
  gateCabinets(gate)
    .map((c) => c.position)
    .filter((c) => Math.abs(c.z - FACILITY_BOXES[gate].centre[2]) > 2)
    .map((c) => [c.x, c.y + 0.8, c.z]);
/** GATE-2's outage glow on its −Z end cabinet, seen from Peron over the solid ceiling beside the openings. */
const GATE2_OUTAGE: Vec3 = [27.2, 8.8, -6.75];

/** Platform floor between the trains. Platform 2 shows from the overview beyond the benches; elsewhere the stairs and their walls stand in front of it. */
const FLOOR_AIM = { 'platform:1': [-16.5, 0.05, -2.5], 'platform:2': [-58.5, 0.05, 2.5] } as const satisfies Record<string, Vec3>;

/**
 * A point of what is drawn for each target, not of its box: steps, cabinet tops, glass, floor. ESC-C1 and
 * STR-C1 (Entrance A, x −154) are under the overview eye, out of its picture: they are clicked from the Entrance A
 * view instead (ENTRANCE_A_AIM).
 */
const OVERVIEW_AIM = {
  ...FLOOR_AIM,
  'facility:ESC-C2': [27.8, 13.1, -36],
  'facility:ESC-C3': [-74.4, 13.1, 21.46],
  'facility:ESC-C4': [-14.6, 13.1, 23.44],
  // Over the gates of GATE-1, which stand in front of its lower half.
  'facility:ESC-P1': [-21, 6.9, -1],
  'facility:ESC-P2': [-5.35, 4.1, -1],
  'facility:STR-C2': [34.1, 13.1, -35.7],
  'facility:STR-C3': [-8.3, 16, 21.4],
  'facility:STR-C4': [54.3, 13.1, 20.35],
  'facility:STR-P1': [-21, 6.5, 0.8],
  'facility:STR-P2': [-5.15, 4.1, 0.8],
  'facility:STR-P3': [18.95, 4.1, 0],
  'facility:LFT-1': [6.9, 7, 0],
  'facility:LFT-2': [-38.8, 13, 21.6],
  'facility:LFT-3': [30.4, 13, -33.5],
  'facility:GATE-1': [-34.8, 8.9, -4.91],
  'facility:GATE-2': [27.2, 8.9, -4.95],
  'facility:PSD-1': [-50, 1.5, -4.95],
  'facility:PSD-2': [-50, 1.5, 4.8],
} as const satisfies Record<string, Vec3>;

/** Points along ESC-C1, on its treads (30°), and STR-C1, both rising toward −X, seen from the Entrance A view: the stair's handrail hides the top of the escalator. */
const ENTRANCE_A_AIM: Record<'ESC-C1' | 'STR-C1', Vec3[]> = {
  'ESC-C1': [-154, -152, -150, -148].map((x) => [x, 13.1 + (-153.8 - x) * Math.tan(Math.PI / 6), -23.66]),
  'STR-C1': [-159.3, -156.3, -153.3, -150.3].map((x) => [x, 12, -21.46]),
};

/** Steps that the empty half of a neighbour's box lies in front of. */
const STEPS_BEHIND_A_BOX: [key: string, steps: Vec3][] = [
  ['facility:STR-P1', [-21, 6.9, 0.8]],
  ['facility:STR-P2', [-5.15, 4.5, 0.8]],
];

/** A real click that must open exactly this popup. */
async function clickOpens(page: Page, key: string, at: Point): Promise<void> {
  await clickScene(page, at);
  await expect(popup(page, key), `a click at ${at.x},${at.y} opens ${key}`).toHaveCount(1);
  await expect(page.locator(SELECTED)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator(SELECTED)).toHaveCount(0);
  await settleViewOffset(page);
}

/** Clicks each point in the overview and counts those that open `key`. */
async function opensAt(page: Page, key: string, world: Vec3[]): Promise<number> {
  let opened = 0;
  for (const w of world) {
    await clickScene(page, screenPoint(page, overview, w));
    await nextFrames(page, 2);
    if ((await popup(page, key).count()) === 1) opened++;
    await page.keyboard.press('Escape');
    await expect(page.locator(SELECTED)).toHaveCount(0);
    await settleViewOffset(page);
  }
  return opened;
}

const ALONG_PLATFORM = Array.from({ length: 10 }, (_, i) => -58.5 + 13 * i);
/** The M1.6 sampling: each platform's middle line, on which the columns stand. Platform 2's lies behind the centre stairs and escalators. */
const PLATFORM_MIDDLE: Record<1 | 2, Vec3[]> = {
  1: ALONG_PLATFORM.map((x) => [x, 0, -2.5]),
  2: ALONG_PLATFORM.map((x) => [x, 0, 2.5]),
};
/** Where each platform shows between the columns: platform 1 all along, platform 2 south and north of the stairs, which stand in front of it. */
const PLATFORM_SHOWN: Record<1 | 2, Vec3[]> = {
  1: [-60, -50, -40, -31, -19, -9, 1, 12, 22, 43].map((x) => [x, 0.05, -2.5]),
  2: [-60.5, -58.5, -52, -50, -42, -40, 42, 45, 52, 55].map((x) => [x, 0.05, 2.5]),
};

async function clickOpensNothing(page: Page, at: Point): Promise<void> {
  await clickScene(page, at);
  await nextFrames(page, 3);
  await expect(page.locator(SELECTED)).toHaveCount(0);
}

for (const viewport of VIEWPORTS) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test('overview shows gates, both tracks, trains and crowd', async ({ page }, testInfo) => {
      await serveStates(page, [EMPTY, BUSY_WITH_OUTAGES]);
      await openOverview(page);
      const before = await drawnShot(page, testInfo.outputPath('overview-empty.png'));
      await advance(page);
      // The outage toasts sit top-centre over the scene; closed, so the gates behind them are measured.
      while ((await page.locator('.toast').count()) > 0) await page.locator('.toast-close').first().click();
      await expect(page.locator('.toast')).toHaveCount(0);
      const after = await drawnShot(page, testInfo.outputPath('overview.png'));

      // The station is static and nothing changes under an opaque roof; a grey train on grey ballast changes least.
      const parts: [string, Vec3[], number][] = [
        ['train on track 1', TRAIN_BODY[1], 10],
        ['train on track 2', TRAIN_BODY[2], 10],
        ['GATE-1', cabinets('GATE-1'), 24],
        ['GATE-2', cabinets('GATE-2'), 24],
      ];
      for (const [name, world, least] of parts) {
        const points = world.map((w) => screenPoint(page, overview, w));
        for (const p of points) expect(await onScene(page, p), `${name} is uncovered`).toBe(true);
        const changed = (await changes(page, before, after, points)).filter((d) => d > least);
        expect(changed.length, `${name} is visible`).toBeGreaterThanOrEqual(Math.ceil(points.length / 2));
      }
      // Figures at waist height on platform 1's first slots beside the points it shows; nearer the edge the train hides them.
      const slots = crowdSlots(1);
      const waists: Vec3[] = [];
      for (let i = 0; i < CROWD_FULL && waists.length < 24; i++) {
        const [x, z] = [slots[i * 2]!, slots[i * 2 + 1]!];
        if (PLATFORM_SHOWN[1].some((s) => Math.abs(s[0] - x) < 3 && Math.abs(s[2] - z) < 0.7)) waists.push([x, 0.9, z]);
      }
      expect(waists.length).toBeGreaterThanOrEqual(12);
      // Owner review v2 hid the crowd-level rings unless a platform is selected: the figures themselves are what
      // changes. Small and pale at 121 m, so any change counts; a static empty slot changes by 0.
      const moved = (await changes(page, before, after, waists.map((w) => screenPoint(page, overview, w)))).filter((d) => d > 5);
      expect(moved.length, 'crowd is visible').toBeGreaterThanOrEqual(Math.ceil(waists.length / 2));
    });

    test('real clicks in the overview open a train, both platforms and each facility', async ({ page }) => {
      await serveStates(page, [EMPTY, BUSY]);
      await openOverview(page);
      for (const [key, world] of [...Object.entries(OVERVIEW_AIM), ...STEPS_BEHIND_A_BOX]) {
        await clickOpens(page, key, screenPoint(page, overview, world));
      }

      await advance(page);
      for (const train of BUSY.trains) {
        await clickOpens(page, `train:${train.id}`, screenPoint(page, overview, [5, 2.5, TRACK_Z[train.track as 1 | 2]]));
      }
      // With a train standing at each edge the platform floor between them still opens its platform.
      for (const [key, world] of Object.entries(FLOOR_AIM)) await clickOpens(page, key, screenPoint(page, overview, world));
    });

    for (const track of [1, 2] as const) {
      test(`platform ${track} is easy to hit from the overview, with and without trains`, async ({ page }) => {
        await serveStates(page, [EMPTY, BUSY]);
        await openOverview(page);
        const key = `platform:${track}`;
        const size = `${viewport.width}x${viewport.height}`;
        for (const state of ['no trains', 'a train at each edge']) {
          if (state !== 'no trains') await advance(page);
          const shown = await opensAt(page, key, PLATFORM_SHOWN[track]);
          const middle = await opensAt(page, key, PLATFORM_MIDDLE[track]);
          console.log(`${key} overview ${size}, ${state}: ${shown}/10 where shown, ${middle}/10 on the middle line`);
          // The placeholder scene (CI, no manifest) has no screen-door rail, so a track 2 train shows on that line.
          if (track === 1 || (await page.evaluate(() => window.__viewer!.assetsMode)) === 'manifest') {
            expect.soft(shown, `${key} opens, ${state}`).toBeGreaterThanOrEqual(8);
          }
        }
      });
    }

    // Layout v2: Entrance A is behind the overview eye; its escalator and stair open from its own view.
    test('ESC-C1 and STR-C1 open from the Entrance A view', async ({ page }) => {
      await serveStates(page, [EMPTY]);
      await openOverview(page);
      await goMoreView(page, 'ent-a', 'ESC-C1');
      await nextFrames(page, 2);
      for (const [id, world] of Object.entries(ENTRANCE_A_AIM)) {
        for (const w of world) await clickOpens(page, `facility:${id}`, screenPoint(page, PRESETS['ent-a'], w));
      }
    });

    test('only the drawn part of a train past the end wall is clickable', async ({ page }) => {
      await serveFixture(page, [AT_END_WALL]);
      await openOverview(page);
      for (const train of AT_END_WALL.trains) {
        const z = TRACK_Z[train.track as 1 | 2];
        await clickOpens(page, `train:${train.id}`, screenPoint(page, overview, [130, 2.5, z]));
        for (const x of [160, 190]) await clickOpensNothing(page, screenPoint(page, overview, [x, 2.5, z]));
      }
    });

    for (const reducedMotion of ['no-preference', 'reduce'] as const) {
      test.describe(`motion ${reducedMotion}`, () => {
        test.use({ reducedMotion });

        test('concourse and Peron land in the solid interior', async ({ page }, testInfo) => {
          await serveStates(page, [EMPTY, BUSY_WITH_OUTAGES, EMPTY, BUSY_WITH_OUTAGES]);
          await openOverview(page);

          const hidden: [PillPreset, Vec3[], Vec3][] = [
            // The train on track 1, and the platform, under the concourse floor beside the first opening.
            ['concourse', [-55, -58].map((x) => [x, 2.5, TRACK_Z[1]]), [-60, 0.05, -4]],
            // GATE-2's outage glow, above the Peron ceiling.
            ['platform', [GATE2_OUTAGE], [27.2, 8.6, -6.75]],
          ];
          for (const [preset, world, behind] of hidden) {
            await land(page, preset);
            await expect(page.locator('.camera-crossfade')).toHaveAttribute('width', '0');
            const before = await drawnShot(page);
            await advance(page);
            // The outages' info toasts (6 s) cover the right of the frame, where GATE-2 is seen from Peron.
            await page.clock.runFor(7000);
            await nextFrames(page, 3);
            const after = await drawnShot(page, testInfo.outputPath(`${preset}.png`));
            const points = world.map((w) => screenPoint(page, PRESETS[preset], w));
            for (const p of points) expect(await onScene(page, p), `${preset} point is uncovered`).toBe(true);
            for (const d of await changes(page, before, after, points)) expect(d, `${preset}: the slab is solid`).toBeLessThan(8);
            await clickOpensNothing(page, screenPoint(page, PRESETS[preset], behind));
            await advance(page);
          }
        });
      });
    }

    test('every flight shows the station, not a blank box', async ({ page }, testInfo) => {
      await page.clock.install({ time: EPOCH });
      await page.clock.pauseAt(EPOCH + 1000);
      await installDrawSwitch(page, false);
      await serveFixture(page, [BUSY]);
      await gotoViewer(page);
      await expect
        .poll(
          async () => {
            await page.clock.runFor(200);
            return page.evaluate(() => window.__viewer?.ready === true && !document.querySelector('.splash'));
          },
          { message: 'loading screen gone', intervals: [20], timeout: 45_000 },
        )
        .toBe(true);

      /** One frame drawn half way through the flight, with the clock paused. */
      const halfWay = async (from: Point, preset: PillPreset, name: string, flightMs: number) => {
        await page.clock.runFor(flightMs / 2);
        const at = await project(page, { kind: 'facility', id: LANDMARK[preset] });
        expect(distance(at, from), `${name} has started`).toBeGreaterThan(LANDED_PX);
        expect(distance(at, landmarkAt(page, preset)), `${name} has not landed`).toBeGreaterThan(LANDED_PX);
        await page.evaluate(() => Object.assign((window as unknown as { __draw: object }).__draw, { drawing: true }));
        await page.clock.runFor(16);
        await stopDrawing(page);
        const png = await page.screenshot({ path: testInfo.outputPath(`flight-${name}.png`), scale: 'css' });
        // Figures, rails and props are the dark pixels; the strip below the scene (green crowd badges) is left out.
        const strip = (await page.locator('.occupancy-strip').boundingBox())!;
        const area = sceneArea(page);
        const above = { ...area, height: Math.min(area.height, Math.floor(strip.y) - area.y) };
        const dark = await countShade(page, png, 'dark', above);
        expect(dark, `station detail visible during ${name}`).toBeGreaterThan(400);
        await page.clock.runFor(flightMs);
      };

      // The first flight stays at the entrance.
      await page.clock.runFor(2500);
      await pickView(page, 'overview');
      await page.clock.runFor(32);
      await halfWay(landmarkAt(page, 'overview', PRESETS['street-a']), 'overview', 'entrance-to-overview', 1200);
      let from: PillPreset = 'overview';
      for (const to of ['concourse', 'platform', 'overview'] as const) {
        const start = screenPoint(page, PRESETS[from], FACILITY_BOXES[LANDMARK[to]].centre);
        await pickView(page, to);
        await page.clock.runFor(32);
        await halfWay(start, to, `${from}-to-${to}`, 1200);
        from = to;
      }
    });
  });
}

test.describe('1280x800', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  // Layout v2: the canopies are part of SHELL-street, which the overview cutaway hides with the passage ceiling.
  test('the hidden street and canopy do not block what is under them', async ({ page }) => {
    await serveFixture(page, [EMPTY]);
    await openOverview(page);
    // ESC-C2's upper end, under the canopy of Entrance B.
    await clickOpens(page, 'facility:ESC-C2', screenPoint(page, overview, [27.8, 17, -45.5]));
  });

  test('crowd-level rings show under a platform only while it is selected', async ({ page }, testInfo) => {
    await serveFixture(page, [BUSY]);
    await openOverview(page);
    test.skip(
      (await page.evaluate(() => window.__viewer!.assetsMode)) !== 'manifest',
      'placeholder capsules stand over their rings (no ../assets/dist)',
    );
    await land(page, 'platform');
    const area = sceneArea(page);
    const clip = (b: { x: number; y: number; width: number; height: number }) => {
      const [top, bottom] = [Math.max(Math.floor(b.y), area.y), Math.min(Math.ceil(b.y + b.height), area.y + area.height)];
      return { x: Math.floor(b.x), y: top, width: Math.ceil(b.width), height: Math.max(0, bottom - top) };
    };
    // The strip's row labels carry green crowd badges of their own: they are left out of the count.
    const labelsArea = clip((await page.locator('.occupancy-strip .strip-rows').boundingBox())!);
    const plainShot = await drawnShot(page);
    const plain = await countShade(page, plainShot, 'green', area);
    await clickScene(page, screenPoint(page, PRESETS.platform, PERON_AIM.platform1Floor));
    await expect(popup(page, 'platform:1')).toHaveCount(1);
    // The selection opens the station panel over the platform's right half: fold it away, the selection stays.
    await expect(page.locator('.station-panel')).toHaveAttribute('data-expanded', 'true');
    await page.keyboard.press(']');
    await expect(page.locator('.panel-tab')).toBeVisible();
    // The scene re-centres as the panel folds: wait until the lens is back where the plain shot was taken.
    await expect.poll(async () => (await syncViewOffset(page)).x, { message: 'lens back to centre' }).toBe(0);
    await nextFrames(page, 3);
    const shot = await drawnShot(page, testInfo.outputPath('rings.png'));
    const beside = async (png: Buffer) => (await countShade(page, png, 'green', area)) - (await countShade(page, png, 'green', labelsArea));
    const rings = (await beside(shot)) - (await beside(plainShot));
    expect(rings, 'green rings under platform 1').toBeGreaterThan(100);
    await page.keyboard.press('Escape');
    await expect(page.locator(SELECTED)).toHaveCount(0);
    expect(await countShade(page, await drawnShot(page), 'green', area), 'rings gone with the selection').toBeLessThanOrEqual(plain + 20);
  });

  test('outline is full strength through the ghosted slab, and hover clears when the mode switches', async ({ page }, testInfo) => {
    await serveFixture(page, [BUSY]);
    await openOverview(page);
    const plain = await drawnShot(page);
    // Two targets under the ghosted concourse slab: the track 1 train selected and platform 1's floor hovered.
    await clickScene(page, screenPoint(page, overview, [5, 2.5, TRACK_Z[1]]));
    const card = page.locator('.popup-anchor[data-target^="train:"]');
    await expect(card).toHaveCount(1);
    const floor = screenPoint(page, overview, FLOOR_AIM['platform:1']);
    await page.mouse.move(floor.x, floor.y);
    // V6: the cursor the user sees over the canvas, not only the body style.
    const shown = () => page.evaluate(({ x, y }) => getComputedStyle(document.elementFromPoint(x, y)!).cursor, floor);
    await expect.poll(shown).toBe('pointer');
    await nextFrames(page, 3);
    const outlined = await drawnShot(page, testInfo.outputPath('outline.png'));
    // The card, its dot and the leader between them: the box spanning the card and the dot.
    const [box, dot] = [(await card.locator('.popup-box').boundingBox())!, (await card.locator('.popup-dot').boundingBox())!];
    const [x0, y0] = [Math.floor(Math.min(box.x, dot.x)), Math.floor(Math.min(box.y, dot.y))];
    const [x1, y1] = [Math.ceil(Math.max(box.x + box.width, dot.x + dot.width)), Math.ceil(Math.max(box.y + box.height, dot.y + dot.height))];
    const cardArea = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
    const edges =
      (await countBrightened(page, plain, outlined, sceneArea(page))) - (await countBrightened(page, plain, outlined, cardArea));
    // Behind a depth-writing slab every edge takes the dim colour and none gains this much.
    expect(edges, 'full-strength outline pixels').toBeGreaterThan(100);

    // The keyboard moves the camera without moving the pointer.
    await pressPreset(page, 'platform');
    await waitFlightOver(page, 'platform');
    await expect.poll(() => page.evaluate(() => document.body.style.cursor)).toBe('');
    await expect.poll(shown).toBe('auto');
  });

  for (const [from, to] of [['overview', 'platform'], ['platform', 'overview']] as const) {
    test.describe(`still scene, ${from} first`, () => {
      test.use({ reducedMotion: 'reduce' }); // moving steps would count as edges

      test(`hover returns on the same target after a switch from ${from} to ${to}`, async ({ page }, testInfo) => {
        await serveFixture(page, [EMPTY]);
        await openOverview(page);
        if (from !== 'overview') await land(page, from);
        // R3F sees no new object here: the escalator's own volume is the nearest one in both presets.
        const aim = (preset: 'overview' | 'platform') =>
          screenPoint(page, PRESETS[preset], preset === 'overview' ? OVERVIEW_AIM['facility:ESC-P1'] : PERON_AIM.escalatorFoot);
        const cursor = () => page.evaluate(() => document.body.style.cursor);
        const start = aim(from);
        await page.mouse.move(start.x, start.y);
        await expect.poll(cursor, { message: `hover in ${from}` }).toBe('pointer');

        await pressPreset(page, to);
        await waitFlightOver(page, to);
        await expect.poll(cursor, { message: 'the switch clears the hover' }).toBe('');
        await expect(page.locator('.camera-crossfade')).toHaveAttribute('width', '0');
        await nextFrames(page, 3);
        const plain = await drawnShot(page);
        const edges = async (shot: Buffer) => countBrightened(page, plain, shot, sceneArea(page), ANY_EDGE);
        expect(await edges(await drawnShot(page)), 'the scene stands still').toBe(0);
        const end = aim(to);
        await page.mouse.move(end.x, end.y); // one step, so the pointer never leaves the escalator
        await expect.poll(cursor, { message: `hover is back in ${to}` }).toBe('pointer');
        await nextFrames(page, 3);
        const outlined = await drawnShot(page, testInfo.outputPath(`hover-again-${to}.png`));
        expect(await edges(outlined), `outline is back in ${to}`).toBeGreaterThan(100);
      });
    });
  }

  test.describe('reduced motion', () => {
    test.use({ reducedMotion: 'reduce' });

    test('an outage glows and restores across both switches', async ({ page }, testInfo) => {
      const out = withOutages(EMPTY, [facilityOutage('ESC-P1', 'warning', 2)]);
      await serveStates(page, [EMPTY, out, EMPTY, out, EMPTY]);
      await openOverview(page);
      // The escalator's lower half, where only the glow turns red.
      const crop = async (preset: PillPreset, name?: string) => {
        await expect(page.locator('.camera-crossfade')).toHaveAttribute('width', '0');
        await drawFrames(page);
        const c = screenPoint(page, PRESETS[preset], PERON_AIM.escalatorFoot);
        const clip = { x: Math.round(c.x - 22), y: Math.round(c.y - 22), width: 44, height: 44 };
        const png = await page.screenshot({ scale: 'css', ...(name ? { path: testInfo.outputPath(name) } : {}) });
        const part = await page.screenshot({ clip, scale: 'css' });
        return { red: await countShade(page, png, 'red', clip), image: part.toString('base64') };
      };

      const cutawayClear = await crop('overview');
      await land(page, 'platform');
      const solidClear = await crop('platform');
      await land(page, 'overview');

      await advance(page); // starts in the cutaway
      expect((await crop('overview', 'outage-cutaway.png')).red, 'glow in the cutaway').toBeGreaterThan(cutawayClear.red + 50);
      await land(page, 'platform');
      expect((await crop('platform', 'outage-solid.png')).red, 'glow after the switch to solid').toBeGreaterThan(solidClear.red + 50);
      expect(await escalatorMarkerShown(page, 'ESC-P1'), 'marker after the switch to solid').toBe(true);
      await advance(page); // clears in solid
      expect((await crop('platform')).image, 'solid restored').toBe(solidClear.image);

      await advance(page); // starts in solid
      expect(await crop('platform').then((c) => c.red), 'glow in solid').toBeGreaterThan(solidClear.red + 50);
      await land(page, 'overview');
      expect((await crop('overview')).red, 'glow after the switch to cutaway').toBeGreaterThan(cutawayClear.red + 50);
      await advance(page); // clears in the cutaway
      expect((await crop('overview')).image, 'cutaway restored').toBe(cutawayClear.image);
      await land(page, 'platform');
      expect((await crop('platform')).image, 'solid restored after the second switch').toBe(solidClear.image);
    });
  });
});
