import { writeFileSync } from 'node:fs';
import { expect, goPreset, openViewer, test } from './helpers';

// Opt-in (PERF=1): headed Chrome on the GPU. The numbers go into the acceptance doc (NFR-01).
const RUN_MS = 60_000;
const MIN_AVG_FPS = 55;
const MAX_FRAME_MS = 100;

test.use({ viewport: { width: 1280, height: 800 } });
test.describe.configure({ retries: 0, timeout: 150_000 });

test('60 s at 60x across the incident keeps 55 fps (NFR-01)', async ({ page }, testInfo) => {
  await openViewer(page, { mockRate: 60 });
  await goPreset(page, 'platform');
  const r = await page.evaluate(
    (ms) =>
      new Promise<{ frames: number; avgFps: number; maxFrameMs: number; sawIncident: boolean; renderer: string }>((done) => {
        const gl = document.querySelector<HTMLCanvasElement>('.scene-slot canvas')?.getContext('webgl2');
        const ext = gl?.getExtension('WEBGL_debug_renderer_info');
        const renderer = gl && ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : 'unknown';
        let first = 0;
        let last = 0;
        let frames = 0;
        let maxFrameMs = 0;
        let sawIncident = false;
        const step = (now: number) => {
          if (first === 0) first = now;
          else {
            frames += 1;
            maxFrameMs = Math.max(maxFrameMs, now - last);
          }
          last = now;
          const t = window.__viewer?.simTime() ?? '';
          if (t >= '07:05:00' && t < '07:12:00') sawIncident = true;
          if (now - first < ms) requestAnimationFrame(step);
          else done({ frames, avgFps: (frames * 1000) / (now - first), maxFrameMs, sawIncident, renderer });
        };
        requestAnimationFrame(step);
      }),
    RUN_MS,
  );
  console.log(`NFR-01 ${JSON.stringify(r)}`);
  writeFileSync(testInfo.outputPath('perf.json'), JSON.stringify(r, null, 2));
  expect(r.sawIncident, 'the run spans the incident').toBe(true);
  expect(r.avgFps).toBeGreaterThanOrEqual(MIN_AVG_FPS);
  expect(r.maxFrameMs).toBeLessThanOrEqual(MAX_FRAME_MS);
});
