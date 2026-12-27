import type { Page } from '@playwright/test';
import {
  expect,
  goPreset,
  gotoViewer,
  installDrawSwitch,
  nextFrames,
  openViewer,
  pixels,
  serveFixture,
  snapshotAt,
  stopDrawing,
  test,
  waitHooks,
} from './helpers';

const bg = { light: 'rgb(242, 244, 243)', dark: 'rgb(16, 21, 20)' } as const;
const cookies = async (page: Page) => (await page.context().cookies()).map((c) => `${c.name}=${c.value}`);

test('?theme=&lang= from another app: stored, painted first, stripped; focus and the others stay (decision 144)', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.route('**/app/*.js', (r) => r.abort());
  await page.goto('/?theme=dark&focus=ESC-P2&lang=en&mockRate=10#x', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  expect(new URL(page.url()).search + new URL(page.url()).hash).toBe('?focus=ESC-P2&mockRate=10#x');
  expect(await page.evaluate(() => [localStorage.getItem('theme'), localStorage.getItem('lang')])).toEqual(['dark', 'en']);
  expect(await cookies(page)).toEqual(['mrt3d_prefs=theme=dark&lang=en']);

  await page.unroute('**/app/*.js');
  await gotoViewer(page, { theme: 'neon', lang: 'fr' });
  await waitHooks(page);
  await expect(page.locator('body')).toHaveCSS('background-color', bg.dark);
  await expect(page.getByRole('button', { name: 'Language: English' })).toBeVisible();
  expect(new URL(page.url()).searchParams.has('theme')).toBe(false);
  expect(new URL(page.url()).searchParams.has('lang')).toBe(false);
  expect(await cookies(page)).toEqual(['mrt3d_prefs=theme=dark&lang=en']);
});

test('the choice made in another app counts before the own copy, and is painted first (decision 580)', async ({ page, baseURL }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(() => {
    localStorage.setItem('theme', 'light');
    localStorage.setItem('lang', 'id');
  });
  await page.context().addCookies([{ name: 'mrt3d_prefs', value: 'theme=dark&lang=en', url: baseURL! }]);
  await page.route('**/app/*.js', (r) => r.abort());
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');

  await page.unroute('**/app/*.js');
  await gotoViewer(page);
  await waitHooks(page);
  await expect(page.locator('body')).toHaveCSS('background-color', bg.dark);
  await expect(page.getByRole('button', { name: 'Theme: Dark' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Language: English' })).toBeVisible();
});

test('hosted, the cookie belongs to the domain that all apps share', async ({ page }) => {
  // The page with its head script; the app itself stays out.
  await page.route('https://3d.sim.test/**', async (r) => {
    const { pathname } = new URL(r.request().url());
    await (['/', '/head.js'].includes(pathname) ? r.fulfill({ response: await page.request.get(pathname) }) : r.abort());
  });
  await page.goto('https://3d.sim.test/?theme=dark&lang=en');
  const [cookie, ...more] = await page.context().cookies();
  expect(more).toEqual([]);
  expect(cookie).toMatchObject({ name: 'mrt3d_prefs', value: 'theme=dark&lang=en', domain: '.sim.test', path: '/', secure: true, httpOnly: false, sameSite: 'Lax' });
  expect(Math.round((cookie!.expires - Date.now() / 1000) / 86_400)).toBe(365);
});

test('a choice in the menus is kept for all apps, and the links to them carry it (decisions 144 and 580)', async ({ page }) => {
  await openViewer(page);
  const dashboard = page.locator('a.dashboard-link');
  const web = page.locator('a.brand');
  await expect(dashboard).toHaveAttribute('href', 'http://localhost:5173/?theme=system&lang=id');
  await expect(web).toHaveAttribute('href', 'http://localhost:4321/?theme=system&lang=id');
  // A page that is only shown says nothing to the other apps.
  expect(await cookies(page)).toEqual([]);
  await page.getByRole('button', { name: /^Tema/ }).click();
  await page.getByRole('menuitemradio', { name: 'Gelap' }).click();
  await page.getByRole('button', { name: 'Bahasa: Bahasa Indonesia' }).click();
  await page.getByRole('menuitemradio', { name: 'English' }).click();
  await expect(dashboard).toHaveAttribute('href', 'http://localhost:5173/?theme=dark&lang=en');
  await expect(web).toHaveAttribute('href', 'http://localhost:4321/?theme=dark&lang=en');
  expect(await cookies(page)).toEqual(['mrt3d_prefs=theme=dark&lang=en']);
  // Only the viewer knows simulated day and night: a link names what shows.
  await page.getByRole('button', { name: 'Theme: Dark' }).click();
  await page.getByRole('menuitemradio', { name: 'Follow simulated day/night' }).click();
  await expect(dashboard).toHaveAttribute('href', 'http://localhost:5173/?theme=light&lang=en');
  expect(await cookies(page)).toEqual(['mrt3d_prefs=theme=sim&lang=en']);
});

/** themeMix on every animation frame until it reaches `to`. */
const sampleMix = (page: Page, to: number) =>
  page.evaluate(
    (goal) =>
      new Promise<number[]>((done) => {
        const seen: number[] = [];
        const t0 = performance.now();
        const tick = () => {
          const m = window.__viewer!.themeMix();
          seen.push(m);
          if (m === goal || performance.now() - t0 > 2000) done(seen);
          else requestAnimationFrame(tick);
        };
        tick();
      }),
    to,
  );

test('a theme change cross-fades the page and the 3D colours over 200 ms; the first paint does not', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  // CI's software renderer takes longer than the fade per frame: skip WebGL draws so frames sample the 200 ms.
  await installDrawSwitch(page);
  await openViewer(page);
  await stopDrawing(page);
  // First paint: already dark, no fade.
  expect(await page.evaluate(() => window.__viewer!.themeMix())).toBe(1);
  await page.evaluate(() => {
    const w = window as Window & { __fades?: number[] };
    w.__fades = [];
    const start = document.startViewTransition.bind(document);
    document.startViewTransition = ((cb: () => void) => {
      const vt = start(cb);
      void vt.ready.then(() => {
        for (const a of document.getAnimations()) {
          if ((a.effect as KeyframeEffect | null)?.pseudoElement?.startsWith('::view-transition')) w.__fades!.push(Number(a.effect!.getTiming().duration));
        }
      });
      return vt;
    }) as typeof document.startViewTransition;
  });
  await page.getByRole('button', { name: /^Tema/ }).click();
  const started = Date.now();
  const mixes = sampleMix(page, 0);
  await page.getByRole('menuitemradio', { name: 'Terang' }).click();
  const seen = await mixes;
  expect(seen.some((m) => m > 0 && m < 1), `in-between 3D colours: ${seen.join(', ')}`).toBe(true);
  expect(seen.at(-1)).toBe(0);
  expect(Date.now() - started).toBeLessThan(2000);
  await expect.poll(() => page.evaluate(() => (window as Window & { __fades?: number[] }).__fades!.length)).toBeGreaterThan(0);
  expect(new Set(await page.evaluate(() => (window as Window & { __fades?: number[] }).__fades))).toEqual(new Set([200]));
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('a theme change switches at once, the 3D colours too', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await openViewer(page);
    expect(await page.evaluate(() => window.__viewer!.themeMix())).toBe(0);
    const transitions = await page.evaluate(() => {
      const w = window as Window & { __vt?: number };
      w.__vt = 0;
      const start = document.startViewTransition.bind(document);
      document.startViewTransition = ((cb: () => void) => {
        w.__vt! += 1;
        return start(cb);
      }) as typeof document.startViewTransition;
      return w.__vt;
    });
    expect(transitions).toBe(0);
    await page.getByRole('button', { name: /^Tema/ }).click();
    await page.getByRole('menuitemradio', { name: 'Gelap' }).click();
    await expect(page.locator('body')).toHaveCSS('background-color', bg.dark);
    expect(await page.evaluate(() => window.__viewer!.themeMix())).toBe(1);
    expect(await page.evaluate(() => (window as Window & { __vt?: number }).__vt)).toBe(0);
  });
});

// Decision 138: the cutaway overview shows the sky at the simulated time, in place of the plain theme void.
for (const [time, sky] of [['12:00:00', 'blue'], ['17:58:00', 'warm']] as const) {
  test(`the overview shows the ${sky} sky at ${time}`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.emulateMedia({ colorScheme: 'light' });
    await serveFixture(page, [{ ...snapshotAt('07:01:30'), sim_time: time }]);
    await openViewer(page);
    await goPreset(page, 'overview');
    // Right of the station, below the header and above the strip: only sky there.
    const [[r, , b]] = (await pixels(page, [{ x: 1150, y: 450 }], { x: 1100, y: 400, width: 100, height: 100 })) as [number, number, number][];
    if (sky === 'blue') expect(b! - r!, `rgb ${r}, ${b}`).toBeGreaterThan(30);
    else expect(r! - b!, `rgb ${r}, ${b}`).toBeGreaterThan(30);
  });
}

test.describe('tone mapping follows the theme (decision 161)', () => {
  test.use({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });

  test('switching to light at runtime shows the same sky as a light start', async ({ page }) => {
    const sky = async () => (await pixels(page, [{ x: 1150, y: 450 }], { x: 1100, y: 400, width: 100, height: 100 }))[0]!;
    const pick = async (from: RegExp, name: string) => {
      await page.getByRole('button', { name: from }).click();
      await page.getByRole('menuitemradio', { name }).click();
      await nextFrames(page, 3);
    };
    await page.emulateMedia({ colorScheme: 'light' });
    await serveFixture(page, [{ ...snapshotAt('07:01:30'), sim_time: '12:00:00' }]);
    await openViewer(page);
    await goPreset(page, 'overview');
    // The street, from where the page came, melts away over it.
    await expect(page.locator('.camera-crossfade')).toHaveAttribute('width', '0');
    const start = await sky();
    await pick(/^Tema/, 'Gelap');
    expect(await sky()).not.toEqual(start);
    await pick(/^Tema/, 'Terang');
    const back = await sky();
    back.forEach((v, i) => expect(Math.abs(v - start[i]!), `rgb ${start.join(',')} -> ${back.join(',')}`).toBeLessThanOrEqual(2));
  });
});
