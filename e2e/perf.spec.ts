import { writeFileSync } from 'node:fs';
import { expect, goPreset, openViewer, test, waitLanded, type PillPreset } from './helpers';

// Opt-in (PERF=1): headed Chrome on the GPU. The numbers go into the acceptance doc (NFR-01).
const RUN_MS = 60_000;
const MIN_AVG_FPS = 55;
const MAX_FRAME_MS = 100;
/** After the fly-in to the overview: flights out of and back into the cutaway, through both solid presets. */
const ROUTE: PillPreset[] = ['platform', 'overview', 'concourse', 'overview'];
/** Long enough that at 60x the incident starts in the overview, short enough that the route fits the run. */
const DWELL_MS = 11_000;

interface Capture {
  frames: number;
  avgFps: number;
  maxFrameMs: number;
  /** Every frame over 60 ms: when it ended and how long it took, in ms. The view changes at about 13, 26, 39 and 52 s. */
  longFrames: [at: number, ms: number][];
  wholeIncident: boolean;
  renderer: string;
  /** Pixels per CSS pixel of the picture at the end of the run (the adaptive dpr's last step). */
  pictureDpr: number;
  /** The canvas changed its size, which stops the page (decision 532). */
  canvasResized: boolean;
}

test.describe.configure({ retries: 0, timeout: 150_000 });

// 2 is what a Retina MacBook shows (decision 78); 1 stays as a second data point.
for (const deviceScaleFactor of [2, 1]) {
  test.describe(`deviceScaleFactor ${deviceScaleFactor}`, () => {
    test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor });

    test(`60 s at 60x across the cutaway, flights and the incident keeps 55 fps at dpr ${deviceScaleFactor} (NFR-01)`, async ({ page }, testInfo) => {
      // The user's default at 1280 is the station panel open; PANEL=collapsed measures without it.
      await page.addInitScript((v) => localStorage.setItem('panel', v), process.env['PANEL'] ?? 'open');
      await openViewer(page, { mockRate: 60 });
      await page.evaluate((ms) => {
        const state = { running: true, result: null as Promise<Capture> | null };
        Object.assign(window, { __perf: state });
        const canvas = document.querySelector<HTMLCanvasElement>('.scene-slot canvas');
        const canvasWidth = canvas?.width;
        const gl = canvas?.getContext('webgl2');
        const ext = gl?.getExtension('WEBGL_debug_renderer_info');
        const renderer = gl && ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : 'unknown';
        state.result = new Promise<Capture>((done) => {
          let first = 0;
          let last = 0;
          let frames = 0;
          let maxFrameMs = 0;
          const longFrames: [number, number][] = [];
          let incident: 'unseen' | 'before' | 'during' | 'whole' = 'unseen';
          const step = (now: number) => {
            if (first === 0) first = now;
            else {
              frames += 1;
              maxFrameMs = Math.max(maxFrameMs, now - last);
              if (now - last > 60) longFrames.push([Math.round(now - first), Math.round(now - last)]);
            }
            last = now;
            const t = window.__viewer?.simTime() ?? '';
            if (incident === 'unseen' && t !== '' && t < '07:05:00') incident = 'before';
            else if (incident === 'before' && t >= '07:05:00' && t < '07:12:00') incident = 'during';
            else if (incident === 'during' && t >= '07:12:00') incident = 'whole';
            if (now - first < ms) {
              requestAnimationFrame(step);
              return;
            }
            state.running = false;
            const pictureDpr = window.__viewer?.pictureDpr() ?? 0;
            const canvasResized = canvas?.width !== canvasWidth;
            done({ frames, avgFps: (frames * 1000) / (now - first), maxFrameMs, longFrames, wholeIncident: incident === 'whole', renderer, pictureDpr, canvasResized });
          };
          requestAnimationFrame(step);
        });
      }, RUN_MS);

      await waitLanded(page, 'overview');
      for (const preset of ROUTE) {
        await page.waitForTimeout(DWELL_MS);
        await goPreset(page, preset);
      }
      const routeInRun = await page.evaluate(() => (window as unknown as { __perf: { running: boolean } }).__perf.running);
      const r = await page.evaluate(() => (window as unknown as { __perf: { result: Promise<Capture> } }).__perf.result);
      console.log(`NFR-01 ${JSON.stringify({ deviceScaleFactor, ...r, routeInRun })}`);
      writeFileSync(testInfo.outputPath('perf.json'), JSON.stringify({ ...r, routeInRun }, null, 2));
      expect(routeInRun, 'the run spans the overview cutaway and the flights both ways').toBe(true);
      expect(r.wholeIncident, 'the run spans the whole incident').toBe(true);
      expect(r.canvasResized).toBe(false);
      expect(r.avgFps).toBeGreaterThanOrEqual(MIN_AVG_FPS);
      expect(r.maxFrameMs).toBeLessThanOrEqual(MAX_FRAME_MS);
    });
  });
}
