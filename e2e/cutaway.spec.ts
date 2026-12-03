import type { Page } from '@playwright/test';
import { FLY_IN_START, PRESETS, type PresetId } from '../src/camera/presets';
import type { Snapshot, Train } from '../src/contracts/types';
import { FACILITY_BOXES, gateCabinets, TRACK_Z, type Vec3 } from '../src/scene/layout';
import {
  clickScene,
  distance,
  drawFrames,
  escalator2MarkerShown,
  expect,
  facilityOutage,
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
  presetPill,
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
  trains: [...BASE.trains, ...snapshotAt('07:04:30').trains] as Train[],
  platforms: EMPTY.platforms.map((p) => ({ ...p, occupancy: 1 })),
};
const BUSY_WITH_OUTAGES = withOutages(
  BUSY,
  (['GATE-1', 'GATE-2', 'STR-C2'] as const).map((id, i) => facilityOutage(id, 'info', i + 1)),
);

/** Both trains centred on the end wall at +150: 60 m of each is drawn, 60 m clipped. */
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
async function waitFlightOver(page: Page, preset: PresetId): Promise<void> {
  const end = landmarkAt(page, preset);
  await expect
    .poll(async () => distance(await project(page, { kind: 'facility', id: LANDMARK[preset] }), end), {
      message: `the flight to ${preset} is over`,
      timeout: 30_000,
    })
    .toBeLessThan(1e-6);
  await nextFrames(page, 2);
}

async function land(page: Page, preset: PresetId): Promise<void> {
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

type Shade = 'green' | 'red';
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
      }
      return count;
    },
    { data: png.toString('base64'), wanted: shade, box: area },
  );
}

/** Red gained by a full-strength outline edge; a dim one stays under 90. */
const FULL_EDGE_RED = 100;
/** Red gained by an edge of any strength, which on the pale overview is all a thin one gains. */
const ANY_EDGE_RED = 20;

/** Pixels that gained an edge of at least `least` (by default full strength) between two screenshots. */
async function countBrightened(page: Page, before: Buffer, after: Buffer, area: Area, least = FULL_EDGE_RED): Promise<number> {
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
      let count = 0;
      for (let i = 0; i < a.length; i += 4) if (b[i]! - a[i]! >= least) count++;
      return count;
    },
    { shots: [before.toString('base64'), after.toString('base64')], box: area, least },
  );
}

/** The scene between the banner and the preset pills. */
function sceneArea(page: Page): Area {
  const { width, height } = page.viewportSize()!;
  return { x: 0, y: 100, width, height: height - 200 };
}

/** Upper body of a stopped train where it shows over the screen doors, clear of the gaps between cars. */
const TRAIN_BODY: Record<1 | 2, Vec3[]> = {
  1: [-16, -12, -7, 5, 12, 27].map((x) => [x, 2.5, -5.9]),
  2: [-16, -12, -7, 5, 12, 27].map((x) => [x, 1.9, TRACK_Z[2]]),
};
/** Cabinets off the outage marker, which draws through everything. */
const cabinets = (gate: 'GATE-1' | 'GATE-2'): Vec3[] =>
  gateCabinets(gate)
    .filter((c) => Math.abs(c.z - FACILITY_BOXES[gate].centre[2]) > 2)
    .map((c) => [c.x, c.y + 0.8, c.z]);
/** The outage box of STR-C2, off its marker. */
const STAIR_OUTAGE: Vec3 = [47, 10.5, 3.5];

const FLOOR_AIM = { 'platform:1': [-7, 0.05, -3.2], 'platform:2': [-7, 0.05, 1.8] } as const satisfies Record<string, Vec3>;

/**
 * A point of what is drawn for each target, not of its box: steps, cabinet tops, glass, floor. Of STR-C1 only
 * a corner shows beside the entrance canopy, of STR-P5 only its side below STR-C2.
 */
const OVERVIEW_AIM = {
  ...FLOOR_AIM,
  'facility:ESC-C1': [-60, 8.82, -2.5],
  'facility:ESC-C2': [-60, 8.82, 2.5],
  'facility:ESC-C3': [60, 8.82, -2.5],
  'facility:ESC-C4': [60, 8.82, 2.5],
  'facility:ESC-P1': [-29.69, 3.1, -1.6],
  'facility:ESC-P2': [-29.69, 3.1, 1.6],
  'facility:ESC-P3': [30.31, 3.1, -1.6],
  'facility:ESC-P4': [30.31, 3.1, 1.6],
  'facility:STR-C1': [-42.64, 7.74, -1.3],
  'facility:STR-C2': [45, 8.8, 2.5],
  'facility:STR-P1': [-55, 3.05, 0],
  'facility:STR-P2': [-45, 3.05, 0],
  'facility:STR-P3': [0, 3.05, 0],
  'facility:STR-P4': [45.74, 3.58, 0],
  'facility:STR-P5': [52.57, 2.19, 1.2],
  'facility:LFT-1': [15, 5.95, 0],
  'facility:GATE-1': [-30, 7, -8],
  'facility:GATE-2': [-30, 7, 8],
  'facility:PSD-1': [9, 1.5, -4.8],
  'facility:PSD-2': [19, 1.5, 4.95],
} as const satisfies Record<string, Vec3>;

/** Steps that the empty half of a neighbour's box lies in front of. */
const STEPS_BEHIND_A_BOX: [key: string, steps: Vec3][] = [
  ['facility:STR-P1', [-53.2, 4.6, 0]],
  ['facility:ESC-P1', [-30.4, 2.6, -1.6]],
];

/** A real click that must open exactly this popup. */
async function clickOpens(page: Page, key: string, at: Point): Promise<void> {
  await clickScene(page, at);
  await expect(popup(page, key), `a click at ${at.x},${at.y} opens ${key}`).toHaveCount(1);
  await expect(page.locator('.popup-anchor')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('.popup-anchor')).toHaveCount(0);
}

/** Clicks each point in the overview and counts those that open `key`. */
async function opensAt(page: Page, key: string, world: Vec3[]): Promise<number> {
  let opened = 0;
  for (const w of world) {
    await clickScene(page, screenPoint(page, overview, w));
    await nextFrames(page, 2);
    if ((await popup(page, key).count()) === 1) opened++;
    await page.keyboard.press('Escape');
    await expect(page.locator('.popup-anchor')).toHaveCount(0);
  }
  return opened;
}

const ALONG_PLATFORM = Array.from({ length: 10 }, (_, i) => -63 + 14 * i);
/** The M1.6 sampling: each platform's middle line. Platform 1's lies behind the centre stairs and escalators. */
const PLATFORM_MIDDLE: Record<1 | 2, Vec3[]> = {
  1: ALONG_PLATFORM.map((x) => [x, 0, -2.5]),
  2: ALONG_PLATFORM.map((x) => [x, 0, 2.5]),
};
/** Where each platform shows beyond the centre facilities: platform 1 up to its far screen-door rail. */
const PLATFORM_SHOWN: Record<1 | 2, Vec3[]> = {
  1: ALONG_PLATFORM.map((x) => [x, 2.6, -4.9]),
  2: PLATFORM_MIDDLE[2],
};

/** 11 points along a stair's length at the height and depth of its overview aim. */
const alongStair = (id: 'STR-C1' | 'STR-P5'): Vec3[] => {
  const { centre, size } = FACILITY_BOXES[id];
  const [, y, z] = OVERVIEW_AIM[`facility:${id}`];
  return Array.from({ length: 11 }, (_, i) => [centre[0] - size[0] / 2 + (size[0] * i) / 10, y, z]);
};

async function clickOpensNothing(page: Page, at: Point): Promise<void> {
  await clickScene(page, at);
  await nextFrames(page, 3);
  await expect(page.locator('.popup-anchor')).toHaveCount(0);
}

for (const viewport of VIEWPORTS) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test('overview shows gates, both tracks, trains and crowd', async ({ page }, testInfo) => {
      await serveStates(page, [EMPTY, BUSY_WITH_OUTAGES]);
      await openOverview(page);
      const before = await drawnShot(page, testInfo.outputPath('overview-empty.png'));
      await advance(page);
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
      const [empty, crowd] = [
        await countShade(page, before, 'green', sceneArea(page)),
        await countShade(page, after, 'green', sceneArea(page)),
      ];
      expect(crowd - empty, 'crowd is visible').toBeGreaterThan(100);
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
          // The placeholder scene (CI, no manifest) has no screen-door rail, so a track 1 train shows on that line.
          if (track === 2 || (await page.evaluate(() => window.__viewer!.assetsMode)) === 'manifest') {
            expect.soft(shown, `${key} opens, ${state}`).toBeGreaterThanOrEqual(8);
          }
        }
      });
    }

    // Covered, not small: the entrance canopy blocks STR-C1 and STR-C2 stands in front of STR-P5 (owner, M1.8 V2).
    test('STR-C1 and STR-P5 open from the overview where they show', async ({ page }) => {
      await serveStates(page, [EMPTY]);
      await openOverview(page);
      const least = { 'STR-C1': 1, 'STR-P5': 8 } as const;
      for (const id of ['STR-C1', 'STR-P5'] as const) {
        const opened = await opensAt(page, `facility:${id}`, alongStair(id));
        console.log(`facility:${id} overview ${viewport.width}x${viewport.height}: ${opened}/11`);
        expect.soft(opened, `${id} opens`).toBeGreaterThanOrEqual(least[id]);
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

          const hidden: [PresetId, Vec3[], Vec3][] = [
            // The train on track 1, and the platform, under the concourse floor.
            ['concourse', [-30, -33].map((x) => [x, 2.5, TRACK_Z[1]]), [-36, 0.05, -3.5]],
            // The concourse stair's outage box, above the Peron ceiling.
            ['platform', [STAIR_OUTAGE], [45, 8.75, 3.6]],
          ];
          for (const [preset, world, behind] of hidden) {
            await land(page, preset);
            await expect(page.locator('.camera-crossfade')).toHaveAttribute('width', '0');
            const before = await drawnShot(page);
            await advance(page);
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
      const halfWay = async (from: Point, preset: PresetId, name: string, flightMs: number) => {
        await page.clock.runFor(flightMs / 2);
        const at = await project(page, { kind: 'facility', id: LANDMARK[preset] });
        expect(distance(at, from), `${name} has started`).toBeGreaterThan(LANDED_PX);
        expect(distance(at, landmarkAt(page, preset)), `${name} has not landed`).toBeGreaterThan(LANDED_PX);
        await page.evaluate(() => Object.assign((window as unknown as { __draw: object }).__draw, { drawing: true }));
        await page.clock.runFor(16);
        await stopDrawing(page);
        const png = await page.screenshot({ path: testInfo.outputPath(`flight-${name}.png`), scale: 'css' });
        expect(await countShade(page, png, 'green', sceneArea(page)), `crowd visible during ${name}`).toBeGreaterThan(40);
        await page.clock.runFor(flightMs);
      };

      await halfWay(landmarkAt(page, 'overview', FLY_IN_START), 'overview', 'fly-in', 2400);
      let from: PresetId = 'overview';
      for (const to of ['concourse', 'platform', 'overview'] as const) {
        const start = screenPoint(page, PRESETS[from], FACILITY_BOXES[LANDMARK[to]].centre);
        await presetPill(page, to).click();
        await page.clock.runFor(32);
        await halfWay(start, to, `${from}-to-${to}`, 1200);
        from = to;
      }
    });
  });
}

test.describe('1280x800', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('the entrance canopy blocks what is under it', async ({ page }) => {
    await serveFixture(page, [EMPTY]);
    await openOverview(page);
    // On the canopy top (entrance-stub 14 x 3.5 x 8 m at ENT-1), above ESC-C2 and in front of STR-C1.
    await clickOpensNothing(page, screenPoint(page, overview, [-54, 15, 3]));
  });

  test('outline is full strength through the ghosted slab, and hover clears when the mode switches', async ({ page }, testInfo) => {
    await serveFixture(page, [BUSY]);
    await openOverview(page);
    const plain = await drawnShot(page);
    const roof = screenPoint(page, overview, [5, 2.5, TRACK_Z[2]]);
    await page.mouse.move(roof.x, roof.y);
    // V6: the cursor the user sees over the canvas, not only the body style.
    const shown = () => page.evaluate(({ x, y }) => getComputedStyle(document.elementFromPoint(x, y)!).cursor, roof);
    await expect.poll(shown).toBe('pointer');
    await nextFrames(page, 3);
    const outlined = await drawnShot(page, testInfo.outputPath('outline.png'));
    // Behind a depth-writing slab every edge takes the dim colour and none gains this much.
    expect(await countBrightened(page, plain, outlined, sceneArea(page)), 'full-strength outline pixels').toBeGreaterThan(100);

    // The keyboard moves the camera without moving the pointer.
    await presetPill(page, 'platform').focus();
    await page.keyboard.press('Space');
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
          screenPoint(page, PRESETS[preset], preset === 'overview' ? OVERVIEW_AIM['facility:ESC-P2'] : PERON_AIM.escalator2Foot);
        const cursor = () => page.evaluate(() => document.body.style.cursor);
        const start = aim(from);
        await page.mouse.move(start.x, start.y);
        await expect.poll(cursor, { message: `hover in ${from}` }).toBe('pointer');

        await presetPill(page, to).focus();
        await page.keyboard.press('Space');
        await waitFlightOver(page, to);
        await expect.poll(cursor, { message: 'the switch clears the hover' }).toBe('');
        await expect(page.locator('.camera-crossfade')).toHaveAttribute('width', '0');
        await nextFrames(page, 3);
        const plain = await drawnShot(page);
        const edges = async (shot: Buffer) => countBrightened(page, plain, shot, sceneArea(page), ANY_EDGE_RED);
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
      const out = withOutages(EMPTY, [facilityOutage('ESC-P2', 'warning', 2)]);
      await serveStates(page, [EMPTY, out, EMPTY, out, EMPTY]);
      await openOverview(page);
      // The escalator's lower half, where only the glow turns red.
      const crop = async (preset: PresetId, name?: string) => {
        await expect(page.locator('.camera-crossfade')).toHaveAttribute('width', '0');
        await drawFrames(page);
        const c = screenPoint(page, PRESETS[preset], [-34, 1.6, 1.6]);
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
      expect(await escalator2MarkerShown(page), 'marker after the switch to solid').toBe(true);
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
