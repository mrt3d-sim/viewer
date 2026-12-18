// Capture mode (decisions 75, 150): one run records light and dark at about 16:30 simulated time.
// Usage: node scripts/capture.ts <viewerUrl> [outDir]; the viewer is a mock build (`VITE_MOCK_MODE=true`), ffmpeg on PATH.
// Output in <outDir> (default work/capture, gitignored), per theme: raw-<theme>.webm (1280×752, the disclaimer bar in the
// bottom 32 px), hero-<theme>.mp4/.webm (the last 28 s up to the orbit's end, cropped to 1280×720 without the bar),
// still-<theme>-1..3.png (dpr 2, 2560×1440, during the orbit), overview-<theme>.png and platform-<theme>.png (README,
// 1280×800 with the HUD); demo-light.gif (README, 8 s of the light orbit, 800×470 with the bar).
import { execFileSync } from 'node:child_process';
import { mkdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Browser, type Page } from '@playwright/test';

const [base = 'http://localhost:5174', outDir = join(import.meta.dirname, '..', 'work', 'capture')] = process.argv.slice(2);
const THEMES = ['light', 'dark'] as const;
type Theme = (typeof THEMES)[number];
const VIEW = { width: 1280, height: 752 };
const CLIP = { x: 0, y: 0, width: 1280, height: 720 };
const ORBIT_S = 24; // CAPTURE_MS in src/camera/CameraRig.tsx
const HERO_S = 28;
const STILLS_AT_S = [4, 10, 16];
const GIF = { fromOrbitS: 2, seconds: 8, width: 800, fps: 10 };
const CAPTURE_URL = `${base}/?capture=1&fixture=pm`;
mkdirSync(outDir, { recursive: true });
const out = (name: string) => join(outDir, name);
const ffmpeg = (...args: string[]) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: 'inherit' });
const until = (page: Page, state: string) =>
  page.waitForFunction((s) => document.documentElement.dataset['capture'] === s, state, { timeout: 120_000, polling: 100 });

async function record(browser: Browser, theme: Theme): Promise<number> {
  const context = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 2, colorScheme: theme, recordVideo: { dir: outDir, size: VIEW } });
  const page = await context.newPage();
  const start = Date.now();
  await page.goto(CAPTURE_URL);
  await until(page, 'done');
  const doneS = (Date.now() - start) / 1000;
  const video = page.video();
  await context.close();
  if (video) renameSync(await video.path(), out(`raw-${theme}.webm`));
  return doneS;
}

async function stills(browser: Browser, theme: Theme): Promise<void> {
  const page = await browser.newPage({ viewport: VIEW, deviceScaleFactor: 2, colorScheme: theme });
  await page.goto(CAPTURE_URL);
  await until(page, 'orbit');
  let waited = 0;
  for (const [i, at] of STILLS_AT_S.entries()) {
    await page.waitForTimeout((at - waited) * 1000);
    waited = at;
    await page.screenshot({ path: out(`still-${theme}-${i + 1}.png`), clip: CLIP });
  }
  await page.close();
}

async function readme(browser: Browser, theme: Theme): Promise<void> {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, colorScheme: theme });
  // The README shows the scene with the station panel folded and the theme chosen, not "system".
  await page.addInitScript(() => localStorage.setItem('panel', 'collapsed'));
  await page.goto(`${base}/?testHooks=1&fixture=pm&theme=${theme}`);
  await page.waitForFunction(() => (window as unknown as { __viewer?: { ready: boolean } }).__viewer?.ready === true, undefined, { timeout: 120_000 });
  await page.waitForTimeout(4000);
  for (const preset of ['overview', 'platform']) {
    await page.evaluate((id) => (window as unknown as { __viewer: { preset(id: string): void } }).__viewer.preset(id), preset);
    await page.waitForTimeout(3500);
    await page.screenshot({ path: out(`${preset}-${theme}.png`) });
  }
  await page.close();
}

const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu'] });
const doneAt: Partial<Record<Theme, number>> = {};
for (const theme of THEMES) {
  doneAt[theme] = await record(browser, theme);
  await stills(browser, theme);
  await readme(browser, theme);
}
await browser.close();

for (const theme of THEMES) {
  const raw = out(`raw-${theme}.webm`);
  const from = String(Math.max(0, doneAt[theme]! - HERO_S));
  const crop = `crop=${CLIP.width}:${CLIP.height}:0:0`;
  ffmpeg('-ss', from, '-i', raw, '-t', String(HERO_S), '-vf', crop, '-an', '-c:v', 'libx264', '-crf', '26', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out(`hero-${theme}.mp4`));
  ffmpeg('-ss', from, '-i', raw, '-t', String(HERO_S), '-vf', crop, '-an', '-c:v', 'libvpx-vp9', '-crf', '38', '-b:v', '0', '-row-mt', '1', out(`hero-${theme}.webm`));
}
const gifFrom = String(Math.max(0, doneAt.light! - ORBIT_S + GIF.fromOrbitS));
ffmpeg(
  '-ss', gifFrom, '-t', String(GIF.seconds), '-i', out('raw-light.webm'),
  '-vf', `fps=${GIF.fps},scale=${GIF.width}:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff:max_colors=128[p];[b][p]paletteuse=dither=bayer:bayer_scale=5`,
  out('demo-light.gif'),
);
console.log(outDir);
