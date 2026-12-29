import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test as base, type Locator, type Page } from '@playwright/test';
import { PerspectiveCamera, Vector3, type DirectionalLight } from 'three';
import { fovFor, isPortrait } from '../src/camera/fov';
import { presetPose, PRESETS, START_VIEW, type CameraPose, type PresetId } from '../src/camera/presets';
import type { StationFacilityId } from '../src/assets/facilityIds';
import type { Alert, Snapshot, StreamMessage } from '../src/contracts/types';
import { markerPosition, markerScale } from '../src/alerts/outages';
import { FACILITY_BOXES, type Vec3 } from '../src/scene/layout';
import { applyMessage, type StationState } from '../src/state/reducer';

export type Target =
  | { kind: 'train'; id: string }
  | { kind: 'platform'; track: number }
  | { kind: 'facility'; id: string };

export interface Point {
  x: number;
  y: number;
}

declare global {
  interface Window {
    __viewer?: {
      readonly ready: boolean;
      readonly assetsMode: 'manifest' | 'placeholder';
      project(t: Target): Point | null;
      trainX(id: string): number | null;
      startFrameLog(id: string): void;
      stopFrameLog(): number[];
      simTime(): string | null;
      doorLeaves(id: string): { name: string; slide: number; x: number; z: number }[];
      screenGlass(id: string): { transparent: boolean; depthWrite: boolean; opacity: number; castShadow: boolean }[];
      psdSlides(track: 1 | 2): number[];
      stepPhase(id: string): number | null;
      viewOffset(): Point;
      themeMix(): number;
      figures(group: 'entrance' | 'concourse' | 'wheelchair' | '1' | '2'): number;
      preset(id: PresetId): void;
      look(pose: CameraPose): void;
      camera(): { eye: Vec3; dir: Vec3 };
      pictureDpr(): number;
      streetShown(): boolean;
      streets(): { finished: boolean; plain: boolean; people: number };
      suns(): DirectionalLight[];
      casts(at: Vec3): boolean;
    };
  }
}

export const DISCLAIMER_EN = 'Concept/demo — not an official MRT Jakarta product; data simulated.';
export const DISCLAIMER_ID = 'Konsep/demo — bukan produk resmi MRT Jakarta; data disimulasikan.';

/**
 * NFR-10, decision 142: the active language's line only, whole and on one line in a 32 px bar; the other
 * language's line is absent.
 */
export async function expectOneLineDisclaimer(bar: Locator, lang: 'id' | 'en'): Promise<void> {
  const [line, other] = lang === 'id' ? [DISCLAIMER_ID, DISCLAIMER_EN] : [DISCLAIMER_EN, DISCLAIMER_ID];
  const text = bar.getByText(line, { exact: true });
  await expect(text).toBeInViewport({ ratio: 1 });
  await expect(text).toHaveAttribute('lang', lang);
  await expect(bar.page().getByText(other)).toHaveCount(0);
  const box = (await bar.boundingBox())!;
  expect(box.height, 'bar height').toBeCloseTo(32, 0);
  const fit = await text.evaluate((el) => ({
    lines: el.getClientRects().length,
    height: el.getBoundingClientRect().height,
    lineHeight: parseFloat(getComputedStyle(el).lineHeight),
    overflow: el.scrollWidth - el.clientWidth,
    right: el.getBoundingClientRect().right,
    barRight: el.parentElement!.getBoundingClientRect().right,
  }));
  expect(fit.height, 'one line box').toBeLessThanOrEqual(fit.lineHeight + 0.5);
  expect(fit.overflow, 'text not cut').toBeLessThanOrEqual(0);
  expect(fit.right, 'text inside the bar').toBeLessThanOrEqual(fit.barRight);
}

/** Decision 142: the narrowest width the one-line disclaimer must fit. */
export const SMALLEST_VIEWPORT = { width: 360, height: 740 };

export const VIEWPORTS = [
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
];

/** Each window of the side-by-side demo on a 1440 px screen (owner decision 2A). */
export const NARROW_VIEWPORTS = [
  { width: 720, height: 780 },
  { width: 720, height: 900 },
];

/** DESIGN Layout < 600 px: the mobile header (mark, clock, menu button); disclaimer specs run here too (NFR-10). */
export const MOBILE_VIEWPORT = { width: 390, height: 844 };

/** The station the preview build serves; without it (CI) the scene is the placeholder. */
export const ASSETS_MANIFEST = resolve(fileURLToPath(new URL('../', import.meta.url)), process.env['ASSETS_DIR'] ?? '../assets/dist', 'manifest.json');

const LOCAL = new Set(['localhost', '127.0.0.1']);

/** Every test fails on a request or socket to another host, and on an uncaught page error. */
export const test = base.extend<{ guards: void }>({
  guards: [
    async ({ context, page }, use) => {
      const external: string[] = [];
      const errors: string[] = [];
      await context.route(
        (url) => url.protocol.startsWith('http') && !LOCAL.has(url.hostname),
        async (route) => {
          external.push(route.request().url());
          await route.abort();
        },
      );
      page.on('websocket', (ws) => {
        if (!LOCAL.has(new URL(ws.url()).hostname)) external.push(ws.url());
      });
      page.on('pageerror', (e) => errors.push(e.message));
      await use();
      expect(external, 'requests to non-local hosts').toEqual([]);
      expect(errors, 'uncaught page errors').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export async function setLang(page: Page, lang: 'id' | 'en'): Promise<void> {
  await page.addInitScript((l) => localStorage.setItem('lang', l), lang);
}

export function catalog(lang: 'id' | 'en'): Record<string, string> {
  return JSON.parse(readFileSync(new URL(`../src/i18n/${lang}.json`, import.meta.url), 'utf8')) as Record<string, string>;
}

/**
 * CI draws in software: the first picture of the streets takes it 10 to 20 s, and every other one up to a second. There only the tests that
 * are about the streets ask for them (`world: 1`); with a graphics chip every test has them, as people do.
 */
const STREETS = process.env['CI'] ? { world: '0' } : {};
export const address = (query: Record<string, string | number> = {}): string => `/?${new URLSearchParams({ testHooks: '1', ...STREETS, ...query } as Record<string, string>).toString()}`;

export async function gotoViewer(page: Page, query: Record<string, string | number> = {}): Promise<void> {
  // The scene specs click across the full width: the station panel starts collapsed unless a spec stored a state.
  await page.addInitScript(() => {
    if (localStorage.getItem('panel') === null) localStorage.setItem('panel', 'collapsed');
  });
  await page.goto(address(query));
}

export async function waitHooks(page: Page): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => typeof window.__viewer), {
      message: 'window.__viewer (test hooks) is missing',
      timeout: 15_000,
    })
    .toBe('object');
  await expect
    .poll(() => page.evaluate(() => window.__viewer?.ready), { message: '__viewer.ready', timeout: 30_000 })
    .toBe(true);
}

/** Loading screen gone, which is when the first flight starts; people and furniture may still be on their way. */
export async function waitOpen(page: Page): Promise<void> {
  await page.waitForFunction(() => window.__viewer && !document.querySelector('.splash'), undefined, { polling: 50, timeout: 45_000 });
}

/** The whole station is on screen. */
export async function waitScene(page: Page): Promise<void> {
  await waitOpen(page);
  await waitHooks(page);
}

/** The page opens at the entrance; most specs look at the station from above. */
export async function flyToOverview(page: Page): Promise<void> {
  await page.evaluate(() => window.__viewer?.preset('overview'));
}

export async function openViewer(page: Page, query: Record<string, string | number> = {}): Promise<void> {
  await gotoViewer(page, query);
  await waitScene(page);
  if (!('focus' in query) && !('capture' in query)) await flyToOverview(page);
}

export function simTime(page: Page): Promise<string> {
  return page.evaluate(() => window.__viewer?.simTime() ?? '');
}

export function toSeconds(time: string): number {
  return time.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
}

export async function waitSimTime(page: Page, time: string, timeout = 30_000): Promise<void> {
  await page.waitForFunction((t) => (window.__viewer?.simTime() ?? '') >= t, time, { polling: 100, timeout });
}

export function project(page: Page, target: Target): Promise<Point | null> {
  return page.evaluate((t) => window.__viewer?.project(t) ?? null, target);
}

export async function nextFrames(page: Page, count: number): Promise<void> {
  await page.evaluate(
    (n) =>
      new Promise<void>((resolve) => {
        let left = n;
        const step = () => {
          left -= 1;
          if (left <= 0) resolve();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    count,
  );
}

/**
 * Lets a test skip WebGL draws. On CI's software renderer one Peron frame takes seconds and each DOM read waits
 * for it, while state, projections, picking and DOM do not depend on drawing. Leave drawing on while loading
 * if pixels are read later (the environment map is drawn once, the shadows only when they change), and drawFrames before every pixel check.
 */
export async function installDrawSwitch(page: Page, drawing = true): Promise<void> {
  await page.addInitScript((initial) => {
    const state = { drawing: initial };
    Object.assign(window, { __draw: state });
    const gl = WebGL2RenderingContext.prototype as unknown as Record<string, (...args: unknown[]) => void>;
    for (const name of ['drawArrays', 'drawArraysInstanced', 'drawElements', 'drawElementsInstanced', 'blitFramebuffer', 'clear']) {
      const original = gl[name]!;
      gl[name] = function (this: unknown, ...args: unknown[]) {
        if (state.drawing) original.apply(this, args);
      };
    }
  }, drawing);
}

export async function stopDrawing(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as { __draw: { drawing: boolean } }).__draw.drawing = false;
  });
}

/**
 * Draws `count` consecutive frames in full, then skips again; the last stays on screen for a screenshot.
 * While every frame is drawn, a software renderer queues them and one screenshot can wait over 10 s.
 */
export async function drawFrames(page: Page, count = 1): Promise<void> {
  await page.evaluate(
    (n) =>
      new Promise<void>((resolve) => {
        const state = (window as unknown as { __draw: { drawing: boolean } }).__draw;
        let left = n;
        // Registered after R3F's loop, so it runs once that frame has rendered.
        const rendered = () => {
          left -= 1;
          if (left > 0) {
            requestAnimationFrame(rendered);
            return;
          }
          state.drawing = false;
          requestAnimationFrame(() => resolve());
        };
        state.drawing = true;
        // They may have changed while nothing was drawn.
        for (const { shadow } of window.__viewer!.suns()) shadow.needsUpdate = true;
        requestAnimationFrame(rendered);
      }),
    count,
  );
}

/** Holds matching requests until the returned function is called. */
export async function holdRequests(page: Page, glob: string): Promise<() => void> {
  let release = (): void => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(glob, async (route) => {
    await held;
    await route.continue();
  });
  return () => release();
}

const FIXTURE_FILE = new URL('../public/mock/bhi-weekday-am-peak.ndjson', import.meta.url);
const FIXTURE_GLOB = '**/mock/bhi-weekday-am-peak.ndjson';

interface Recorded {
  message: StreamMessage;
  state: StationState;
}

let recording: Recorded[] | undefined;

function recorded(): Recorded[] {
  if (recording) return recording;
  let state: StationState | null = null;
  const out: Recorded[] = [];
  for (const line of readFileSync(FIXTURE_FILE, 'utf8').split('\n')) {
    if (line.trim() === '') continue;
    const message = JSON.parse(line) as StreamMessage;
    const result = applyMessage(state, message);
    if (result.kind !== 'applied') throw new Error(`fixture message ${message.seq} does not apply: ${result.kind}`);
    state = result.state;
    out.push({ message, state });
  }
  recording = out;
  return out;
}

/** The recording's state after the last message at or before `time`, as a snapshot. */
export function snapshotAt(time: string): Snapshot {
  const at = recorded().filter((r) => r.message.sim_time <= time).at(-1);
  if (!at) throw new Error(`nothing recorded at or before ${time}`);
  return structuredClone(at.state.snapshot);
}

/** Every state the recording passes through at `time` (some sim seconds carry several messages). */
export function snapshotsDuring(time: string): Snapshot[] {
  return recorded()
    .filter((r) => r.message.sim_time === time)
    .map((r) => r.state.snapshot);
}

/** The recording between two sim times: a snapshot, then its unchanged deltas. */
export function recordingBetween(from: string, to: string): StreamMessage[] {
  const first = snapshotAt(from);
  const rest = recorded()
    .filter((r) => r.message.seq > first.seq && r.message.sim_time <= to)
    .map((r) => r.message);
  return [first, ...rest];
}

/**
 * Serves `messages` in place of the mock fixture; a single snapshot replays unchanged, so the scene stays still.
 * With `hold`, the data only arrives when the returned function is called.
 */
export async function serveFixture(page: Page, messages: StreamMessage[], hold = false): Promise<() => void> {
  let release = (): void => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  if (!hold) release();
  const body = messages.map((m) => JSON.stringify(m)).join('\n');
  // What came before the fixture is not what came before these.
  await page.route(FIXTURE_GLOB.replace('.ndjson', '.history.json'), (route) => route.fulfill({ json: null }));
  await page.route(FIXTURE_GLOB, async (route) => {
    await held;
    await route.fulfill({ body, contentType: 'application/x-ndjson' });
  });
  return () => release();
}

const HOUR_MS = 3_600_000;
const EPOCH = Date.parse('2026-01-01T00:00:00Z');

/** Serves the states an hour apart on a fake clock, so each stays until `advanceState`. */
export async function serveStates(page: Page, states: Snapshot[]): Promise<void> {
  await page.clock.install({ time: EPOCH });
  const timeline = [...states, states.at(-1)!].map((state, i) => ({
    ...state,
    seq: i + 1,
    emitted_at: new Date(EPOCH + i * HOUR_MS).toISOString(),
  }));
  await serveFixture(page, timeline);
}

export async function advanceState(page: Page): Promise<void> {
  await page.clock.fastForward(HOUR_MS);
}

export function facilityOutage(facility: string, severity: Alert['severity'], n: number): Alert {
  return {
    id: `alr-90${n}`,
    key: 'alert.facility_out_of_service',
    params: { facility_id: facility },
    severity,
    subject: { kind: 'facility', id: facility },
    raised_at: '07:16:00',
    incident_id: `inc-90${n}`,
  } as Alert;
}

export function withOutages(snapshot: Snapshot, alerts: Alert[]): Snapshot {
  const out = new Map(alerts.map((a) => [a.params['facility_id'], a.incident_id]));
  return {
    ...snapshot,
    facilities: snapshot.facilities.map((f) =>
      out.has(f.id) ? ({ ...f, status: 'out_of_service', incident_id: out.get(f.id) } as typeof f) : f,
    ),
    alerts,
  };
}

function cameraAt(pose: CameraPose, width: number, height: number): PerspectiveCamera {
  const camera = new PerspectiveCamera(fovFor(width, height), width / height, 0.1, 2000);
  camera.position.set(...pose.eye);
  camera.lookAt(...pose.target);
  camera.updateMatrixWorld();
  return camera;
}

function viewportOf(page: Page): { width: number; height: number } {
  const size = page.viewportSize();
  if (!size) throw new Error('the page has no viewport');
  return size;
}

/** The lens shift last read from the page (re-centring beside the docked panel); 0 until read. */
const viewOffsets = new WeakMap<Page, Point>();

/** Reads the app's current lens shift; screenPoint applies it from then on. Landing helpers call it while they wait. */
export async function syncViewOffset(page: Page): Promise<Point> {
  const off = (await page.evaluate(() => window.__viewer?.viewOffset())) ?? { x: 0, y: 0 };
  viewOffsets.set(page, off);
  return off;
}

/** Waits until a selection's auto-opened panel has folded and the lens shift is back at rest, then syncs it. */
export async function settleViewOffset(page: Page): Promise<void> {
  let last = '';
  await expect
    .poll(async () => {
      const now = JSON.stringify(await syncViewOffset(page));
      const same = now === last;
      last = now;
      return same;
    }, { intervals: [100] })
    .toBe(true);
}

/** Where a world point lands on screen with the camera at `pose` (and the lens shift last synced). */
export function screenPoint(page: Page, pose: CameraPose, world: Vec3): Point {
  const { width, height } = viewportOf(page);
  const v = new Vector3(...world).project(cameraAt(pose, width, height));
  const off = viewOffsets.get(page) ?? { x: 0, y: 0 };
  return { x: ((v.x + 1) / 2) * width - off.x, y: ((1 - v.y) / 2) * height - off.y };
}

/** screenPoint, or null where the hook's project() has none: behind the camera or outside the viewport. */
export function screenPointInView(page: Page, pose: CameraPose, world: Vec3): Point | null {
  const { width, height } = viewportOf(page);
  const depth = new Vector3(...world).project(cameraAt(pose, width, height)).z;
  if (depth <= -1 || depth >= 1) return null;
  const p = screenPoint(page, pose, world);
  return p.x < 0 || p.x > width || p.y < 0 || p.y > height ? null : p;
}

/** CSS pixels per metre at a world point's depth. */
function pixelsPerMetre(page: Page, pose: CameraPose, world: Vec3): number {
  const { width, height } = viewportOf(page);
  const depth = -new Vector3(...world).applyMatrix4(cameraAt(pose, width, height).matrixWorldInverse).z;
  return height / (2 * depth * Math.tan((fovFor(width, height) * Math.PI) / 360));
}

/** The Utama views with a landmark (keys 1–3). */
export type PillPreset = 'overview' | 'concourse' | 'platform';

/** A facility each preset has on screen, used to see where the camera is. */
export const LANDMARK = {
  overview: 'GATE-1',
  concourse: 'GATE-1',
  platform: 'ESC-P1',
} as const satisfies Record<PillPreset, keyof typeof FACILITY_BOXES>;

export const LANDED_PX = 1;

export function distance(a: Point | null, b: Point | null): number {
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : Infinity;
}

/** The view's pose in this window: upright phones have their own. */
function poseIn(page: Page, view: PresetId): CameraPose {
  const { width, height } = viewportOf(page);
  return presetPose(view, isPortrait(width, height));
}

export function landmarkAt(page: Page, preset: PillPreset, pose: CameraPose = poseIn(page, preset)): Point {
  return screenPoint(page, pose, FACILITY_BOXES[LANDMARK[preset]].centre);
}

/** Waits until the hook projects the preset's landmark where that preset pose puts it. */
export async function waitLanded(page: Page, preset: PillPreset): Promise<void> {
  await expect
    .poll(async () => {
      await syncViewOffset(page);
      return distance(await project(page, { kind: 'facility', id: LANDMARK[preset] }), landmarkAt(page, preset));
    }, {
      message: `camera lands on the ${preset} preset`,
      timeout: 30_000,
    })
    .toBeLessThanOrEqual(LANDED_PX);
}

export function viewItem(page: Page, view: PresetId): Locator {
  return page.locator(`.views-menu [data-view="${view}"]`);
}

/** Chooses a view from the toolbar's views menu with the mouse. */
export async function pickView(page: Page, view: PresetId): Promise<void> {
  await page.locator('.cam-tool[aria-keyshortcuts="V"]').click();
  await viewItem(page, view).click();
}

/** Chooses a Utama view by its key (1–3); the pointer does not move. */
export async function pressPreset(page: Page, preset: PillPreset): Promise<void> {
  await page.keyboard.press(String(['overview', 'concourse', 'platform'].indexOf(preset) + 1));
}

export async function goPreset(page: Page, preset: PillPreset): Promise<void> {
  await pickView(page, preset);
  await waitLanded(page, preset);
}

/** Chooses a view from the views menu and waits until `landmark` projects where that pose puts it. */
/** Flies to a view by the test hook: a facility's view before its incident, when no menu or data offers it. */
export async function goHookView(page: Page, view: PresetId, landmark: StationFacilityId): Promise<void> {
  await page.evaluate((v) => window.__viewer?.preset(v), view);
  await waitLandedOn(page, view, landmark);
}

export async function goMoreView(page: Page, view: Exclude<PresetId, PillPreset>, landmark: StationFacilityId): Promise<void> {
  await pickView(page, view);
  await waitLandedOn(page, view, landmark);
}

const poseOf = ({ eye, dir }: { eye: Vec3; dir: Vec3 }): CameraPose => ({ eye, target: [eye[0] + dir[0], eye[1] + dir[1], eye[2] + dir[2]] });

export async function cameraPose(page: Page): Promise<CameraPose> {
  return poseOf(await page.evaluate(() => window.__viewer!.camera()));
}

/** Where the camera stands, to the millimetre. */
export function cameraEye(page: Page): Promise<number[]> {
  return page.evaluate(() => window.__viewer!.camera().eye.map((v) => Math.round(v * 1000) / 1000));
}

/** Waits until `landmark` projects where the view's pose puts it. */
export async function waitLandedOn(page: Page, view: PresetId, landmark: StationFacilityId): Promise<void> {
  await expect
    .poll(async () => {
      await syncViewOffset(page);
      return distance(await project(page, { kind: 'facility', id: landmark }), screenPoint(page, poseIn(page, view), FACILITY_BOXES[landmark].centre));
    }, {
      message: `camera lands on the ${view} view`,
      timeout: 30_000,
    })
    .toBeLessThan(1e-6);
}

/** The street stair of the entrance where the page opens. */
const START_LANDMARK = 'STR-C1';

export function waitStartView(page: Page): Promise<void> {
  return waitLandedOn(page, START_VIEW, START_LANDMARK);
}

/**
 * Records the camera on every frame after the loading screen, under which it visits several views.
 * Call before the page loads; the returned function stops it.
 */
export async function recordFromOpening(page: Page): Promise<() => Promise<CameraPose[]>> {
  await page.addInitScript(() => {
    const track = { cameras: [] as { eye: Vec3; dir: Vec3 }[], on: true };
    Object.assign(window, { __opening: track });
    const step = () => {
      if (!track.on) return;
      if (window.__viewer && !document.querySelector('.splash')) track.cameras.push(window.__viewer.camera());
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  return async () => {
    const cameras = await page.evaluate(() => {
      const track = (window as unknown as { __opening: { cameras: { eye: Vec3; dir: Vec3 }[]; on: boolean } }).__opening;
      track.on = false;
      return track.cameras;
    });
    return cameras.map(poseOf);
  };
}

/** The escalator the Peron preset faces (group 1). ESC-P2, the demo incident, stands behind group 1 from there. */
export const PERON_ESCALATOR = 'ESC-P1';

/**
 * Points on parts visible from the Peron preset. The pick points of the platforms, of a stopped train and of ESC-P1 are hidden from
 * there by the stairs and the columns, as they would be for a person clicking: a train shows through its screen doors, and only
 * one at track 1, because walls stand round the stairs between the two tracks.
 */
export const PERON_AIM = {
  trainBody: (trainX: number): Vec3 => [trainX - 34, 1.7, -5.19],
  platform1Floor: [-35, 0.05, -3.5] as Vec3,
  platform2Floor: [-36.6, 0.05, 0.5] as Vec3,
  escalatorFoot: [-33.89, 0.6, -1] as Vec3,
  escalatorSteps: [-33, 1.4, -1] as Vec3,
};

/** True when the 3D canvas, not the HUD, a popup or a toast, is topmost at the point. */
export function onScene(page: Page, p: Point): Promise<boolean> {
  return page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('.scene-slot') != null, p);
}

export async function clickScene(page: Page, p: Point): Promise<void> {
  expect(await onScene(page, p), `scene is uncovered at ${p.x},${p.y}`).toBe(true);
  await page.mouse.click(p.x, p.y);
}

export async function clickTrain(page: Page, id: string): Promise<void> {
  const x = await page.evaluate((t) => window.__viewer?.trainX(t) ?? null, id);
  expect(x, `trainX(${id})`).not.toBeNull();
  await clickScene(page, screenPoint(page, PRESETS.platform, PERON_AIM.trainBody(x!)));
}

/** PERON_ESCALATOR at its foot, or a few steps higher while a popup covers that. */
export async function clickPeronEscalator(page: Page): Promise<void> {
  // An open popup scales in, and its edge may settle on the escalator's foot: choose the point afterwards.
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const unplaced = document.querySelectorAll('.popup-anchor:not([data-placed])').length;
          const entering = document.getAnimations().filter((animation) => {
            const el = animation.effect instanceof KeyframeEffect ? animation.effect.target : null;
            return animation.playState === 'running' && el?.classList.contains('popup-card');
          }).length;
          return unplaced + entering;
        }),
      { message: 'open popups have settled' },
    )
    .toBe(0);
  const foot = screenPoint(page, PRESETS.platform, PERON_AIM.escalatorFoot);
  await clickScene(page, (await onScene(page, foot)) ? foot : screenPoint(page, PRESETS.platform, PERON_AIM.escalatorSteps));
}

/** An open popover, or for a platform (no popover since redesign 1.4) its selected row in the station panel. */
export function popup(page: Page, key: string): Locator {
  return key.startsWith('platform:')
    ? page.locator(`.panel-row[data-target="${key}"][aria-pressed="true"]`)
    : page.locator(`.popup-anchor[data-target="${key}"]`);
}

/** One element per selected target: its popover, or a platform's selected panel row. */
export const SELECTED = '.popup-anchor, .plat-row[aria-pressed="true"]';

type Rgb = [red: number, green: number, blue: number];

interface Clip {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Colours at `points` (CSS px) of a screenshot, decoded by the browser. */
export async function pixels(page: Page, points: Point[], clip: Clip): Promise<Rgb[]> {
  return pixelsOf(page, await page.screenshot({ clip, scale: 'css' }), points, clip);
}

/** Colours at `points` of an earlier CSS-scale screenshot of `clip`. */
export async function pixelsOf(page: Page, png: Buffer, points: Point[], clip: Clip): Promise<Rgb[]> {
  return page.evaluate(
    async ({ data, at }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      return at.map((p) => {
        const d = ctx.getImageData(Math.round(p.x), Math.round(p.y), 1, 1).data;
        return [d[0], d[1], d[2]] as [number, number, number];
      });
    },
    { data: png.toString('base64'), at: points.map((p) => ({ x: p.x - clip.x, y: p.y - clip.y })) },
  );
}

const ICON_SIZE_M = 1.4;
/** The x-octagon is drawn at 72 % of the plate, on a 24-unit grid. */
const ICON_UNIT = 0.72 / 24;

/** An escalator whose outage marker the specs read; the demo incident is on ESC-P2. */
export type MarkedEscalator = 'ESC-P2' | 'ESC-P1';

/**
 * The view each marked escalator's marker is read from: walls and props hide markers since owner review v2, and
 * ESC-P2 is behind group 1 from Peron.
 */
export const MARKER_VIEW = { 'ESC-P2': 'incident', 'ESC-P1': 'platform' } as const satisfies Record<MarkedEscalator, PresetId>;

/** Where an escalator's marker has salmon strokes and where the dark plate shows between them, seen from its view. */
function markerProbe(page: Page, id: MarkedEscalator): { points: Point[]; strokes: number; clip: Clip } {
  const pose = PRESETS[MARKER_VIEW[id]];
  // The marker hangs over the escalator's lower landing.
  const world = markerPosition(id);
  const c = screenPoint(page, pose, world);
  const u = pixelsPerMetre(page, pose, world) * ICON_SIZE_M * markerScale(id) * ICON_UNIT;
  const at = (dx: number, dy: number): Point => ({ x: c.x + dx * u, y: c.y + dy * u });
  const stroke = [at(0, 0), at(-2, -2), at(2, -2), at(-2, 2), at(2, 2), at(0, -10), at(0, 10), at(-10, 0), at(10, 0)];
  const plate = [at(0, -6), at(0, 6), at(-6, 0), at(6, 0)];
  const r = Math.ceil(12 * u);
  const clip = { x: Math.floor(c.x - r), y: Math.floor(c.y - r), width: 2 * r, height: 2 * r };
  return { points: [...stroke, ...plate], strokes: stroke.length, clip };
}

/** The escalator's red glow alone does not match: it has no dark plate between the strokes. */
function isMarker(colours: Rgb[], strokes: number): boolean {
  const salmon = colours.slice(0, strokes).every(([red, green]) => red > 100 && red > green + 20);
  const dark = colours.slice(strokes).every((rgb) => Math.max(...rgb) < 90);
  return salmon && dark;
}

/** An escalator's marker probe colours in a screenshot taken now, and whether they show the marker. */
export async function escalatorMarkerSample(page: Page, id: MarkedEscalator = 'ESC-P2'): Promise<{ shown: boolean; colours: Rgb[] }> {
  const { points, strokes, clip } = markerProbe(page, id);
  const colours = await pixels(page, points, clip);
  return { shown: isMarker(colours, strokes), colours };
}

/** Whether an escalator's marker is in a screenshot taken now. */
export async function escalatorMarkerShown(page: Page, id: MarkedEscalator = 'ESC-P2'): Promise<boolean> {
  return (await escalatorMarkerSample(page, id)).shown;
}

interface MarkerFrame {
  at: number;
  /** null: the drawing buffer could not be read on that frame. */
  colours: Rgb[] | null;
}

/**
 * Samples the marker's pixels from the WebGL canvas on every animation frame. The callback runs after R3F's in
 * the same task, so the buffer still holds the frame just drawn.
 */
export async function watchMarker(page: Page, id: MarkedEscalator = 'ESC-P2'): Promise<void> {
  const { points, clip } = markerProbe(page, id);
  await page.evaluate(
    ({ at, area }) => {
      const frames: { at: number; colours: [number, number, number][] | null }[] = [];
      Object.assign(window, { __markerFrames: frames });
      const copy = document.createElement('canvas');
      copy.width = area.width;
      copy.height = area.height;
      const ctx = copy.getContext('2d', { willReadFrequently: true })!;
      const sample = () => {
        const gl = document.querySelector<HTMLCanvasElement>('.scene-slot canvas');
        // An undrawn frame would repeat the last drawn one and pass for agreement.
        const undrawn = (window as unknown as { __draw?: { drawing: boolean } }).__draw?.drawing === false;
        if (gl && undrawn) frames.push({ at: Date.now(), colours: null });
        else if (gl) {
          const k = gl.width / gl.clientWidth;
          ctx.clearRect(0, 0, area.width, area.height);
          ctx.drawImage(gl, area.x * k, area.y * k, area.width * k, area.height * k, 0, 0, area.width, area.height);
          const { data } = ctx.getImageData(0, 0, area.width, area.height);
          let readable = true;
          const colours = at.map((p) => {
            const i = (Math.round(p.y - area.y) * area.width + Math.round(p.x - area.x)) * 4;
            if (data[i + 3] === 0) readable = false;
            return [data[i], data[i + 1], data[i + 2]] as [number, number, number];
          });
          frames.push({ at: Date.now(), colours: readable ? colours : null });
          if (frames.length > 6000) frames.shift();
        }
        requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    },
    { at: points, area: clip },
  );
}

/** Consecutive frames that must agree before the marker counts as visible or gone. */
export const SETTLED_FRAMES = 3;

/**
 * When, after `since`, the marker became visible (or gone) and stayed so on consecutive frames: the time of
 * the frame after the first of them, by when that one was on screen. null while it has not.
 */
export async function markerSettledAt(page: Page, shown: boolean, since: number, id: MarkedEscalator = 'ESC-P2'): Promise<number | null> {
  const { strokes } = markerProbe(page, id);
  const frames = await page.evaluate(
    (from) => (window as unknown as { __markerFrames: MarkerFrame[] }).__markerFrames.filter((f) => f.at >= from),
    since,
  );
  let run = 0;
  for (let i = 0; i < frames.length; i++) {
    const { colours } = frames[i]!;
    run = colours && isMarker(colours, strokes) === shown ? run + 1 : 0;
    if (run === SETTLED_FRAMES) return frames[i - SETTLED_FRAMES + 2]!.at;
  }
  return null;
}
