// Capture, four modes, everything from mock builds:
//
//   node scripts/capture.ts hero <viewerUrl> [outDir]
//     The web landing page, light and dark, without HUD and disclaimer bar (the page has its own): hero-<theme>-1600.mp4
//     (1600×900) and -1080.mp4 (1080×810, for phones), 9 s that loop: a train pulls in, its doors open. hero-<theme>.png
//     (1920×1080) is the clips' first frame. view-light.png (3200×1892): the platform with a train, cut open.
//   node scripts/capture.ts readme <viewerUrl> <dashboardUrl> [outDir]
//     docs/media, HUD on: demo-light.gif (800×500, the story in DEMO below) and the stills overview-light.png,
//     platform-light.png, incident-light.png (1280×800) and phone-light.png (390×844 at dpr 2).
//   node scripts/capture.ts dusk <viewerUrl> <recording.ndjson> [outDir]
//     docs/media/entrance-dusk.png (1280×800), from a recording of 17:55 (docs/notes.md has the command).
//   node scripts/capture.ts sign-in <viewerUrl> [outDir]
//     The pictures of the sign-in page, for ../auth/public: street-evening.webp (18:02) and street-night.webp (19:30), 1444×1636.
//
// `hero` and `readme` play the afternoon recording (`?fixture=pm`). The dashboard of `readme` is a live build whose services do
// not exist: the script answers for auth, and the recording comes from "Lihat jam sibuk", as for any visitor.
// ffmpeg on PATH. Default outDir work/capture (gitignored); the files for docs/media are copied there by hand.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Browser, type Page } from '@playwright/test';

const ROOT = join(import.meta.dirname, '..');
const [mode, viewerUrl, ...rest] = process.argv.slice(2);
const second = mode === 'readme' || mode === 'dusk' ? rest.shift() : undefined;
if (!viewerUrl || !['hero', 'readme', 'dusk', 'sign-in'].includes(mode ?? '') || (['readme', 'dusk'].includes(mode ?? '') && !second)) {
  console.error('usage: capture.ts hero|sign-in <viewerUrl> [outDir] | readme <viewerUrl> <dashboardUrl> [outDir] | dusk <viewerUrl> <recording.ndjson> [outDir]');
  process.exit(2);
}
const outDir = rest[0] ?? join(ROOT, 'work', 'capture');
mkdirSync(outDir, { recursive: true });

const THEMES = ['light', 'dark'] as const;
type Theme = (typeof THEMES)[number];
type Pose = { eye: [number, number, number]; target: [number, number, number] };
interface Hooks {
  ready: boolean;
  simTime(): string | null;
  preset(id: string): void;
  look(pose: Pose): void;
}
type HookWindow = Window & { __viewer?: Hooks };

const out = (name: string) => join(outDir, name);
const ffmpeg = (...args: string[]) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: 'inherit' });
/** The lines of a recording, and what came before it: `--record` writes that beside it. */
const readRecording = (path: string) =>
  Object.assign(readFileSync(path, 'utf8').trim().split('\n'), { history: readFileSync(path.replace('.ndjson', '.history.json'), 'utf8') });
let RECORDING = readRecording(join(ROOT, 'public/mock/bhi-weekday-pm-1630.ndjson'));

/** Serves the recording from the snapshot at `from` on, with what came before it, in either app, once the returned function is called. */
async function serveFrom(page: Page, from: string): Promise<() => void> {
  const at = RECORDING.findIndex((l) => l.includes('"type":"snapshot"') && l.includes(`"sim_time":"${from}"`));
  if (at < 0) throw new Error(`no snapshot at ${from}`);
  let release = () => {};
  const go = new Promise<void>((r) => (release = r));
  // The app asks for the one beside the recording that it means to play.
  await page.route('**/mock/*.history.json', (r) => r.fulfill({ body: RECORDING.history, contentType: 'application/json' }));
  await page.route('**/mock/*.ndjson', async (r) => {
    await go;
    await r.fulfill({ body: RECORDING.slice(at).join('\n') });
  });
  return release;
}

const simTime = (page: Page) => page.evaluate(() => (window as HookWindow).__viewer!.simTime() ?? '');
const look = (page: Page, pose: Pose) => page.evaluate((p) => (window as HookWindow).__viewer!.look(p), pose);
const preset = (page: Page, id: string) => page.evaluate((p) => (window as HookWindow).__viewer!.preset(p), id);
const loaded = (page: Page) =>
  page.evaluate(() => (window as HookWindow).__viewer?.ready === true && document.querySelector('.splash') === null);

/** Stops every app clock: time then moves only by `clock.runFor`, so each frame is exact however slow the machine is. */
async function stopClock(page: Page): Promise<void> {
  const epoch = Date.parse('2026-01-01T00:00:00Z');
  await page.clock.install({ time: epoch });
  await page.clock.pauseAt(epoch + 1000);
}

async function passLoading(page: Page): Promise<void> {
  while (!(await loaded(page))) {
    await page.clock.runFor(50);
    await page.waitForTimeout(10);
  }
}

const sceneOnly = (page: Page) => page.addStyleTag({ content: 'body * { visibility: hidden !important } canvas { visibility: visible !important }' });

// ---------- hero ----------

const VIEW = { width: 1280, height: 720 };
const HERO_FPS = 25;
/** Beside the rails under the platform edge: the train comes head-on and stops in front of the camera. */
const TRACKSIDE: Pose = { eye: [53, 1.9, -9.4], target: [40, 1.75, -0.8] };
/** On the platform before track 1: the doors open on the right, behind them the north stair. */
const DOORS: Pose = { eye: [47.5, 1.85, 0.9], target: [40, 1.45, -2.6] };
/** At the north end beside the bench: the doors open right before the eye and no passenger comes in the picture during the shot. Bench and door stand whole in what a flat window and a phone show of it, and the sign of the stair hangs free under the label of the page. */
const NORTH_END: Pose = { eye: [57.2, 1.6, 2.0], target: [48.29, 1.333, -2.54] };
/** The two shots, in simulated time. Both play at normal speed: the page has no place for a speed label. The first begins 9 s before the recording has the train at its stop: in the last 5 s it covers only 10 m. */
const HERO_SHOTS = [
  { pose: TRACKSIDE, at: '16:28:21', seconds: 5, rate: 1 },
  { pose: NORTH_END, at: '16:28:30', seconds: 4, rate: 1 },
];
/** The clip starts here in the first shot, where the train is large: the still shows this frame, and the loop has no gap. */
const HERO_STARTS_S = 3;

async function hero(browser: Browser, theme: Theme): Promise<void> {
  const frames = out(`hero-frames-${theme}`);
  rmSync(frames, { recursive: true, force: true });
  mkdirSync(frames, { recursive: true });
  const total = HERO_SHOTS.reduce((n, shot) => n + shot.seconds * HERO_FPS, 0);
  const name = (i: number) => join(frames, `${String((i + total - HERO_STARTS_S * HERO_FPS) % total).padStart(3, '0')}.png`);
  let n = 0;
  for (const { pose, at, seconds, rate } of HERO_SHOTS) {
    const page = await browser.newPage({ viewport: VIEW, deviceScaleFactor: 1.5, colorScheme: theme });
    await stopClock(page);
    const start = await serveFrom(page, '16:28:15');
    await page.goto(`${viewerUrl}/?testHooks=1&theme=${theme}&mockRate=${rate}`);
    await passLoading(page);
    await sceneOnly(page);
    // The stopped clock draws every 16 ms, a picture is taken every 40: a train would move 32 and 48 ms in turn. With 20 ms every picture is two steps.
    await page.evaluate(
      (ms) => Object.assign(window, { requestAnimationFrame: (draw: FrameRequestCallback) => setTimeout(() => draw(performance.now()), ms), cancelAnimationFrame: clearTimeout }),
      500 / HERO_FPS,
    );
    await look(page, pose);
    await page.clock.runFor(3000);
    start();
    await page.waitForTimeout(500);
    while ((await simTime(page)) < at) await page.clock.runFor(1000 / HERO_FPS);
    for (let i = 0; i < seconds * HERO_FPS; i++) {
      if (i > 0) await page.clock.runFor(1000 / HERO_FPS);
      await page.screenshot({ path: name(n++) });
    }
    await page.close();
  }
  for (const [width, filter] of [
    [1600, 'scale=1600:900:flags=lanczos'],
    [1080, 'crop=ih*4/3:ih,scale=1080:810:flags=lanczos'],
  ] as const) {
    ffmpeg(
      '-framerate', String(HERO_FPS), '-i', join(frames, '%03d.png'), '-vf', `${filter},format=yuv420p`,
      '-c:v', 'libx264', '-crf', '21', '-preset', 'slow',
      // Without these tags a browser takes the film for BT.709 and shows it about 3 % lighter than its still.
      '-bsf:v', 'h264_metadata=colour_primaries=1:transfer_characteristics=13:matrix_coefficients=6',
      '-movflags', '+faststart', out(`hero-${theme}-${width}.mp4`),
    );
  }
  renameSync(join(frames, '000.png'), out(`hero-${theme}.png`));
  rmSync(frames, { recursive: true });
}

/**
 * The landing page's "3D view" picture: the platform cut open, people on both floors, a train at the platform. The eye is almost as high as the
 * see-through floor of the ticket hall, so that who stands on it does not seem to hover. The next joint of two cars in the picture, which flickers
 * near by, is 21 m further along the track.
 */
const VIEW_SHOT: { from: string; pose: Pose } = { from: '16:29:15', pose: { eye: [-21.6, 7.8, 18.2], target: [5, 1, -2.2] } };

async function viewPicture(browser: Browser): Promise<void> {
  const page = await browser.newPage({ viewport: { width: 1600, height: 978 }, deviceScaleFactor: 2, colorScheme: 'light' });
  (await serveFrom(page, VIEW_SHOT.from))();
  await page.goto(`${viewerUrl}/?capture=1&testHooks=1&fixture=pm`);
  while (!(await loaded(page))) await page.waitForTimeout(200);
  await page.waitForTimeout(3000);
  await look(page, VIEW_SHOT.pose);
  await page.waitForTimeout(3000);
  await page.screenshot({ path: out('view-light.png'), clip: { x: 0, y: 0, width: 1600, height: 946 } });
  await page.close();
}

// ---------- sign-in ----------

/** Entrance A over the bicycle rack, cut out of a large window: like a longer lens, so that the entrance is large in a narrow picture. */
const STREET = {
  pose: { eye: [-192, 18.7, -21.3], target: [-173, 18.3, -23.1] } satisfies Pose,
  window: { width: 1680, height: 1904 },
  clip: { x: 462, y: 514, width: 722, height: 818 },
};

/** A quiet moment of the recording with another time of day: the page says that time beside the picture. */
async function streetPicture(browser: Browser, name: string, time: string): Promise<void> {
  const page = await browser.newPage({ viewport: STREET.window, deviceScaleFactor: 2 });
  await page.addInitScript(() => {
    localStorage.setItem('panel', 'collapsed'); // an open panel moves the middle of the scene
    localStorage.setItem('building-names', 'off');
  });
  await stopClock(page);
  const body = RECORDING.find((l) => l.includes('"type":"snapshot"'))!.replace(/"sim_time":"[^"]+"/, `"sim_time":"${time}"`);
  await page.route('**/mock/*.ndjson', (r) => r.fulfill({ body }));
  await page.goto(`${viewerUrl}/?testHooks=1&theme=light`);
  await passLoading(page);
  await sceneOnly(page);
  await look(page, STREET.pose);
  await page.clock.runFor(4500);
  const png = await page.screenshot({ clip: STREET.clip });
  const webp = await page.evaluate(async (src) => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = new OffscreenCanvas(image.width, image.height);
    canvas.getContext('2d')!.drawImage(image, 0, 0);
    return [...new Uint8Array(await (await canvas.convertToBlob({ type: 'image/webp', quality: 0.9 })).arrayBuffer())];
  }, `data:image/png;base64,${png.toString('base64')}`);
  writeFileSync(out(`${name}.webp`), Buffer.from(webp));
  console.log(name, await simTime(page), webp.length, 'bytes');
  await page.close();
}

// ---------- readme ----------

/** A viewer page with the HUD, theme and language fixed and the station panel folded, past its loading screen. */
async function openHud(page: Page, theme: Theme, query = ''): Promise<void> {
  await page.addInitScript(() => localStorage.setItem('panel', 'collapsed'));
  await page.goto(`${viewerUrl}/?testHooks=1&fixture=pm&theme=${theme}&lang=id${query}`);
}

async function still(browser: Browser, o: { name: string; theme: Theme; width?: number; height?: number; dpr?: number; view: string; from: string }): Promise<void> {
  const page = await browser.newPage({ viewport: { width: o.width ?? 1280, height: o.height ?? 800 }, deviceScaleFactor: o.dpr ?? 1, colorScheme: o.theme });
  (await serveFrom(page, o.from))();
  await openHud(page, o.theme);
  while (!(await loaded(page))) await page.waitForTimeout(200);
  await page.waitForTimeout(3000);
  await preset(page, o.view);
  await page.waitForTimeout(6000);
  await page.screenshot({ path: out(`${o.name}.png`) });
  console.log(o.name, await simTime(page));
  await page.close();
}

const DEMO = { viewer: { width: 1000, height: 625 }, dashboard: { width: 1280, height: 800 }, gifWidth: 800, fps: 12.5, rate: 6 };
/** Every frame is this wide, whatever the viewport: ffmpeg starts the GIF again at a size change. */
const FRAME_W = 2000;
const FRAMES = out('demo-frames');
/**
 * The demo GIF, frame by frame on the fake clock. The recording plays at DEMO.rate; cuts skip simulated time, never reorder it.
 */
async function demo(browser: Browser): Promise<void> {
  rmSync(FRAMES, { recursive: true, force: true });
  mkdirSync(FRAMES, { recursive: true });
  const step = 1000 / DEMO.fps;
  let n = 0;
  const newPage = async (viewport: { width: number; height: number }) => {
    const page = await browser.newPage({ viewport, deviceScaleFactor: FRAME_W / viewport.width, colorScheme: 'light', locale: 'id-ID' });
    await page.addInitScript(() => {
      localStorage.setItem('panel', 'collapsed');
      localStorage.setItem('strip', 'collapsed');
    });
    await stopClock(page);
    return page;
  };
  const shoot = async (page: Page, seconds: number, each?: (done: number) => Promise<void>) => {
    const frames = Math.round(seconds * DEMO.fps);
    for (let i = 1; i <= frames; i++) {
      await each?.(i / frames);
      await page.clock.runFor(step);
      await page.screenshot({ path: join(FRAMES, `${String(n++).padStart(3, '0')}.png`) });
    }
  };
  /** A drawn pointer: headless Chromium has none. The real one moves only onto its target, so nothing on the way lights up. */
  const pointer = async (page: Page, x: number, y: number, pressed = false) => {
    await page.evaluate(([px, py, down]) => {
      let el = document.getElementById('demo-pointer');
      if (!el) {
        el = document.createElement('div');
        el.id = 'demo-pointer';
        el.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;pointer-events:none';
        el.innerHTML =
          '<i style="position:absolute;left:-22px;top:-22px;width:44px;height:44px;border-radius:50%;background:#0b6e6e55;border:2px solid #0b6e6e;box-sizing:border-box"></i>' +
          '<svg width="30" height="36" viewBox="0 0 20 24" style="position:absolute;left:-2px;top:-2px"><path d="M2 2v17l4.6-4.2 3 6.8 3.2-1.4-3-6.6H16z" fill="#111" stroke="#fff" stroke-width="1.6"/></svg>';
        document.body.append(el);
      }
      el.style.transform = `translate(${px}px, ${py}px)`;
      (el.firstElementChild as HTMLElement).style.visibility = down ? 'visible' : 'hidden';
    }, [x, y, pressed] as const);
  };
  const ease = (t: number) => t * t * (3 - 2 * t);
  const glide = (page: Page, a: { x: number; y: number }, b: { x: number; y: number }) => (t: number) =>
    pointer(page, a.x + (b.x - a.x) * ease(t), a.y + (b.y - a.y) * ease(t));
  const centre = async (page: Page, selector: string) => {
    const box = (await page.locator(selector).first().boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const runTo = async (page: Page, time: string) => {
    while ((await simTime(page)) < time) await page.clock.runFor(50);
  };
  /** The viewer at `pose`, playing from `from`. */
  const viewerAt = async (pose: Pose, from: string) => {
    const page = await newPage(DEMO.viewer);
    const start = await serveFrom(page, from);
    await page.goto(`${viewerUrl}/?testHooks=1&theme=light&lang=id&mockRate=${DEMO.rate}`);
    await passLoading(page);
    await look(page, pose);
    await page.clock.runFor(3000);
    start();
    await page.waitForTimeout(500);
    return page;
  };

  // 1. A train arrives on track 1 and its doors open (16:28:30). 2. A cut to escalator 2: it stops (16:30:00), and the pointer on its way to "Lihat".
  const viewer = await viewerAt(DOORS, '16:28:15');
  await runTo(viewer, '16:28:21');
  // The doors take their 2.2 s in real time, whatever the rate is.
  await shoot(viewer, 4);
  await preset(viewer, 'incident');
  await runTo(viewer, '16:29:54');
  await shoot(viewer, 2.1);
  const show = await centre(viewer, '.toast .btn-small');
  await shoot(viewer, 0.7, glide(viewer, { x: 640, y: 380 }, show));
  await viewer.mouse.move(show.x, show.y);
  await shoot(viewer, 0.2, () => pointer(viewer, show.x, show.y, true));
  // 3. Its card.
  await viewer.mouse.click(show.x, show.y);
  await pointer(viewer, -50, -50);
  await shoot(viewer, 2.1);
  await viewer.close();

  // 4. The dashboard: the same alert, and the click on "Lihat di 3D".
  const dashboard = await newPage(DEMO.dashboard);
  // From its start, where the past ends: the chart counts people, and would have a hole up to 16:30:25.
  (await serveFrom(dashboard, '16:28:00'))();
  await dashboard.route('**/v1/session', (r) =>
    r.fulfill({ json: { state: 'signed_out', user: null }, headers: { 'access-control-allow-origin': new URL(second!).origin, 'access-control-allow-credentials': 'true' } }),
  );
  await dashboard.goto(`${second}/?theme=light&lang=id&mockRate=${DEMO.rate}#controls`);
  const play = dashboard.getByRole('button', { name: 'Lihat jam sibuk' });
  while ((await play.count()) === 0) {
    await dashboard.clock.runFor(50);
    await dashboard.waitForTimeout(10);
  }
  await play.click();
  await dashboard.evaluate(() => (location.hash = '#station'));
  const link = '.alert-row .alert-actions a.btn';
  const time = dashboard.locator('.clock-sim');
  while ((await time.count()) === 0 || (await time.innerText()) < '16.30.25') {
    await dashboard.clock.runFor(50);
    await dashboard.waitForTimeout(10);
  }
  await dashboard.waitForTimeout(500);
  const to = await centre(dashboard, link);
  const rest = { x: 620, y: 600 };
  await shoot(dashboard, 0.3, () => pointer(dashboard, rest.x, rest.y));
  await shoot(dashboard, 0.9, glide(dashboard, rest, to));
  await dashboard.mouse.move(to.x, to.y);
  await shoot(dashboard, 0.5);
  await shoot(dashboard, 0.3, () => pointer(dashboard, to.x, to.y, true));
  const href = (await dashboard.locator(link).first().getAttribute('href'))!;
  await dashboard.close();

  // 5. What that link opens: the viewer on the escalator (the tail of its fly-in).
  const opened = await newPage(DEMO.viewer);
  (await serveFrom(opened, '16:30:40'))();
  await opened.goto(`${viewerUrl}/${new URL(href).search}&testHooks=1&mockRate=${DEMO.rate}`);
  await passLoading(opened);
  await opened.clock.runFor(1000);
  await shoot(opened, 2.2);
  await opened.close();

  ffmpeg(
    '-framerate', String(DEMO.fps), '-i', join(FRAMES, '%03d.png'),
    '-vf', `scale=${DEMO.gifWidth}:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=full:max_colors=256[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`,
    out('demo-light.gif'),
  );
  console.log(`demo-light.gif: ${n} frames, ${n / DEMO.fps} s`);
}

const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu'] });
if (mode === 'hero') {
  for (const theme of THEMES) await hero(browser, theme);
  await viewPicture(browser);
} else if (mode === 'sign-in') {
  await streetPicture(browser, 'street-evening', '18:02:00');
  await streetPicture(browser, 'street-night', '19:30:00');
} else if (mode === 'dusk') {
  RECORDING = readRecording(second!);
  await still(browser, { name: 'entrance-dusk', theme: 'dark', view: 'street-a', from: '17:55:00' });
} else {
  await still(browser, { name: 'overview-light', theme: 'light', view: 'overview', from: '16:28:20' });
  await still(browser, { name: 'platform-light', theme: 'light', view: 'platform', from: '16:28:20' });
  await still(browser, { name: 'incident-light', theme: 'light', view: 'incident', from: '16:29:55' });
  await still(browser, { name: 'phone-light', theme: 'light', view: 'incident', from: '16:29:55', width: 390, height: 844, dpr: 2 });
  await demo(browser);
}
await browser.close();
console.log(outDir);
