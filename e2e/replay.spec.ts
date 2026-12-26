import AxeBuilder from '@axe-core/playwright';
import type { Page, WebSocketRoute } from '@playwright/test';
import { PRESETS } from '../src/camera/presets';
import type { Schemas, Snapshot } from '../src/contracts/types';
import { cameraEye, catalog, expect, expectOneLineDisclaimer, gotoViewer, setLang, snapshotAt, test, toSeconds, waitOpen, waitScene, waitSimTime } from './helpers';

// Live build: what a visitor sees without a click at any hour, and the way between the recording of the peak hour and real time.

const BASE = snapshotAt('07:16:30');
const real = (over: Partial<Snapshot>, clock: Partial<Schemas['Clock']> = {}): Snapshot => ({ ...BASE, clock: { ...BASE.clock, mode: 'realtime', ...clock }, ...over });
const NOON = real({ sim_time: '12:00:00' });
const PEAK = real({ sim_time: '07:30:00' });
const CLOSED = real({
  sim_time: '00:30:00',
  trains: [],
  platforms: BASE.platforms.map(({ track }) => ({ track, waiting: 0, occupancy: 0, crowd_level: 'normal' as const })),
});
const RECORDING = 'Rekaman jam sibuk';

interface Api {
  sockets: WebSocketRoute[];
  /** What the next connection gets first. */
  state: Snapshot;
}

/** The api's stream, standing still at `state`. */
async function serve(page: Page, state: Snapshot): Promise<Api> {
  const api: Api = { sockets: [], state };
  await page.routeWebSocket(/\/api\/v1\/stream$/, (ws) => {
    api.sockets.push(ws);
    ws.send(JSON.stringify(api.state));
  });
  return api;
}

const search = (page: Page) => page.evaluate(() => new URLSearchParams(location.search).get('replay'));
const bar = (page: Page) => page.locator('.replay-bar');
const people = async (page: Page) => Number(await page.locator('.kpi:visible', { hasText: /Orang di peron|People on the platform/ }).locator('.kpi-value').innerText());
const figures = (page: Page, group: 'entrance' | 'concourse' | 'wheelchair' | '1' | '2') => page.evaluate((g) => window.__viewer!.figures(g), group);
const dashboardReplay = async (page: Page) => new URL((await page.locator('.dashboard-link').getAttribute('href'))!).searchParams.get('replay');
const simSeconds = (page: Page) => page.evaluate(() => window.__viewer!.simTime()!).then(toSeconds);

/** What stands on the scene and touches the bar. */
const touching = (page: Page) =>
  page.evaluate(() => {
    const b = document.querySelector('.replay-bar')!.getBoundingClientRect();
    return ['.header', '.camera-toolbar', '.floor-switch', '.station-panel', '.tour', '.toast', '.late-chip', '.occupancy-strip', '.world-credit', '.disclaimer-bar'].filter((selector) =>
      Array.from(document.querySelectorAll(selector)).some((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && getComputedStyle(el).visibility === 'visible' && r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top;
      }),
    );
  });

async function open(page: Page, state: Snapshot, query: Record<string, string | number> = {}): Promise<Api> {
  await page.addInitScript(() => localStorage.setItem('panel', 'open'));
  const api = await serve(page, state);
  await gotoViewer(page, query);
  await waitScene(page);
  return api;
}

for (const [viewport, colorScheme] of [
  [{ width: 1440, height: 900 }, 'light'],
  [{ width: 390, height: 844 }, 'dark'],
] as const) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport, colorScheme, hasTouch: viewport.width < 600 });

    for (const [name, state] of [['midday', NOON], ['midnight, closed', CLOSED]] as const) {
      test(`${name}, no click: people at the entrance, trains, and what it is; those on the platform once the camera is down there`, async ({ page }, testInfo) => {
        await page.addInitScript(() => localStorage.setItem('panel', 'open'));
        const api = await serve(page, state);
        await gotoViewer(page);
        await waitOpen(page);
        // From the first look on: the recording waited for the loading screen.
        expect(await simSeconds(page)).toBeLessThan(toSeconds('07:22:40'));
        const first = await people(page);
        expect(first).toBeGreaterThan(20);
        await waitScene(page);
        await expect(bar(page)).toContainText('Rekaman jam sibuk · hari kerja');
        await expect(page.locator('.mode-label:visible')).toHaveText(RECORDING);
        await expect.poll(() => people(page)).toBeGreaterThan(first);
        await expect.poll(() => figures(page, 'entrance')).toBeGreaterThanOrEqual(12);
        await expect.poll(() => figures(page, 'wheelchair')).toBeGreaterThan(0);
        for (const id of ['TS-15', 'TS-16']) expect(await page.evaluate((t) => window.__viewer!.trainX(t), id), id).toBeCloseTo(0, 1);
        expect(await search(page)).toBeNull();
        expect(api.sockets).toHaveLength(1);
        expect(await touching(page)).toEqual([]);
        await expect(bar(page)).toBeInViewport({ ratio: 1 });
        await expectOneLineDisclaimer(page.locator('.disclaimer-bar'), 'id');
        await page.waitForTimeout(2600);
        await page.screenshot({ path: testInfo.outputPath(`${name}.png`) });
        // The street hides the platform below it, and its people with it.
        expect(await figures(page, '1')).toBe(0);
        await page.evaluate(() => window.__viewer!.preset('platform'));
        await expect.poll(() => figures(page, '1')).toBeGreaterThan(0);
      });
    }

    test('closed in real time says so; nobody is at the entrance or on the concourse', async ({ page }, testInfo) => {
      await open(page, CLOSED, { replay: 'off' });
      await expect(bar(page)).toContainText('Stasiun tutup');
      await expect(page.locator('.mode-label:visible')).toHaveText('Waktu nyata');
      await expect.poll(async () => [await figures(page, 'entrance'), await figures(page, 'concourse'), await figures(page, 'wheelchair')]).toEqual([0, 0, 0]);
      expect(await search(page)).toBe('off');
      await page.waitForTimeout(2600);
      await page.screenshot({ path: testInfo.outputPath('closed.png') });
    });

    test('there and back: the address, the label and the dashboard link follow; one source at a time', async ({ page }, testInfo) => {
      const recordings: string[] = [];
      page.on('request', (r) => void (r.url().endsWith('.ndjson') && recordings.push(r.url())));
      const api = await open(page, NOON, { replay: 'off' });
      await expect(bar(page)).toContainText('Stasiun sedang sepi');
      await expect(page.locator('.clock-sim')).toHaveText('12.00.00 WIB');
      expect(await dashboardReplay(page)).toBe('off');
      await page.waitForTimeout(2600);
      await page.screenshot({ path: testInfo.outputPath('quiet.png') });

      const button = bar(page).getByRole('button');
      if (viewport.width < 600) expect((await button.boundingBox())!.height, 'touch target').toBeGreaterThanOrEqual(44);
      await button.press('Enter');
      await expect(page.locator('.mode-label:visible')).toHaveText(RECORDING);
      await expect(button).toHaveText('Lihat waktu nyata');
      await expect(button).toBeFocused();
      const t0 = Number(await search(page));
      expect(await dashboardReplay(page)).toBe(String(t0));
      expect(Math.abs(Date.now() / 1000 - t0 - ((await simSeconds(page)) - toSeconds('06:55:00')))).toBeLessThan(2);
      const { violations } = await new AxeBuilder({ page }).include('.replay-bar').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      expect(violations).toEqual([]);

      api.state = real({ sim_time: '12:00:30' });
      await button.click();
      await expect(page.locator('.clock-sim')).toHaveText('12.00.30 WIB');
      await expect(bar(page)).toContainText('Stasiun sedang sepi');
      expect(await search(page)).toBe('off');
      expect(await dashboardReplay(page)).toBe('off');
      expect(api.sockets).toHaveLength(2);
      expect(recordings).toHaveLength(1);
      await page.reload();
      // The first snapshot decides, long before the station is on screen: whoever wants the recording asks for it then.
      await expect(page.locator('.clock-sim')).toHaveText('12.00.30 WIB');
      expect(recordings).toHaveLength(1);
    });
  });
}

for (const width of [360, 390]) {
  for (const lang of ['id', 'en'] as const) {
    test(`${width} px, ${lang}: bar and mode chip are whole`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 740 });
      await setLang(page, lang);
      const text = catalog(lang);
      for (const [query, state, chip, words] of [
        ['1', NOON, 'mode.peak', 'replay.on'],
        ['off', NOON, 'mode.realtime', 'replay.quiet'],
      ] as const) {
        await open(page, state, { replay: query, world: 1 });
        await expect(bar(page)).toContainText(text[words]!);
        await expect(page.locator('.mode-label:visible')).toHaveText(text[chip]!);
        const cut = await page.evaluate(() =>
          ['.replay-bar', '.replay-bar p', '.replay-bar button', '.sheet-title-row', '.sheet-title-row .panel-title', '.mode-chip'].filter((selector) =>
            Array.from(document.querySelectorAll<HTMLElement>(selector)).some((el) => {
              const r = el.getBoundingClientRect();
              return r.width > 0 && (el.scrollWidth > el.clientWidth + 1 || r.right > innerWidth || r.left < 0);
            }),
          ),
        );
        expect(cut).toEqual([]);
        await expect(page.locator('.world-credit')).toBeVisible();
        expect(await touching(page)).toEqual([]);
        await page.screenshot({ path: testInfo.outputPath(`${query}.png`) });
      }
    });
  }
}

test.describe('1280x800', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('07:30 on a weekday stays live, without a bar', async ({ page }) => {
    const api = await open(page, PEAK);
    await expect(page.locator('.clock-sim')).toHaveText('07.30.00 WIB');
    await expect(page.locator('.mode-label:visible')).toHaveText('Waktu nyata');
    await expect(bar(page)).toHaveCount(0);
    expect(await search(page)).toBeNull();
    // Nor does it change when the peak is over: only the first snapshot decides.
    api.sockets[0]!.send(JSON.stringify(real({ sim_time: '09:00:00', seq: BASE.seq + 1 })));
    await expect(bar(page)).toContainText('Stasiun sedang sepi');
    await expect(page.locator('.clock-sim')).toHaveText('09.00.00 WIB');
  });

  test('as text only the recording runs too, and a train is announced', async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'mrt3d_prefs', value: 'view=text', url: baseURL! }]);
    await serve(page, NOON);
    await gotoViewer(page);
    await expect(page.locator('.mode-label:visible')).toHaveText(RECORDING);
    const seen = toSeconds((await page.locator('.clock-sim .num').innerText()).replaceAll('.', ':'));
    await expect.poll(async () => toSeconds((await page.locator('.clock-sim .num').innerText()).replaceAll('.', ':')) - seen, { message: 'the clock runs' }).toBeGreaterThanOrEqual(3);
    // TS-15 leaves at 07:24:10; a link to 07:24:00 saves the wait.
    await gotoViewer(page, { replay: Math.round(Date.now() / 1000) - 29 * 60 });
    await expect(page.locator('.announcer')).toContainText('Kereta TS-15 berangkat dari jalur 2.', { timeout: 30_000 });
    await expect(page.locator('canvas')).toHaveCount(0);
  });

  test('640 px, a laptop at 200 %: the header keeps one row and every button, with the longest label', async ({ page, context, baseURL }) => {
    await page.setViewportSize({ width: 640, height: 400 });
    await serve(page, NOON);
    for (const lang of ['id', 'en'] as const) {
      await context.addCookies([{ name: 'mrt3d_prefs', value: `lang=${lang}&view=text`, url: baseURL! }]);
      await gotoViewer(page);
      await expect(page.locator('.mode-label:visible')).toHaveText(catalog(lang)['mode.peak']!);
      for (const size of ['', 'large', 'larger']) {
        await page.evaluate((v) => (window as unknown as { sharePref(name: string, value: string): void }).sharePref('text', v), size);
        const header = await page.evaluate(() => ({
          height: document.querySelector('.header')!.getBoundingClientRect().height,
          right: Math.max(...Array.from(document.querySelectorAll('.header :is(a, button)'), (el) => el.getBoundingClientRect().right)),
        }));
        expect.soft(header.height, `${lang}, ${size || 'normal'}`).toBeLessThan(60);
        expect.soft(header.right, `${lang}, ${size || 'normal'}`).toBeLessThanOrEqual(640);
      }
    }
  });

  test('a demo at midday stays live', async ({ page }) => {
    await open(page, real({ sim_time: '12:00:00' }, { mode: 'simulated', multiplier: 10 }));
    await expect(page.locator('.mode-label:visible')).toHaveText('Simulasi 10×');
    await expect(bar(page)).toHaveCount(0);
  });

  test('a recording that does not load leaves real time on screen', async ({ page }) => {
    await page.route('**/mock/*.ndjson', (r) => r.fulfill({ status: 404 }));
    await open(page, NOON);
    await expect(page.locator('.clock-sim')).toHaveText('12.00.00 WIB');
    await expect(bar(page)).toContainText('Stasiun sedang sepi');
  });

  test('a link with t0 shows the same second in two tabs, never asks the api, and finds its train', async ({ page, context }) => {
    const t0 = Math.floor(Date.now() / 1000) - 20 * 60;
    const api = await open(page, NOON, { replay: t0, focus: 'TS-15' });
    await expect(page.locator('.popup-anchor[data-target="train:TS-15"]')).toBeVisible();
    expect(api.sockets).toHaveLength(0);
    const other = await context.newPage();
    await open(other, NOON, { replay: t0 });
    const [a, b] = await Promise.all([simSeconds(page), simSeconds(other)]);
    expect(Math.abs(a - b)).toBeLessThanOrEqual(1);
    expect(await dashboardReplay(page)).toBe(String(t0));
  });

  test('?focus= without replay is the live station', async ({ page }) => {
    await open(page, NOON, { focus: 'ESC-P2' });
    await expect(page.locator('.clock-sim')).toHaveText('12.00.00 WIB');
    await expect(page.locator('.popup-anchor[data-target="facility:ESC-P2"]')).toBeVisible();
  });

  test('the tour leads to a platform where a train rolls in', async ({ page }, testInfo) => {
    await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }));
    await open(page, NOON);
    const card = page.locator('.tour');
    await expect(card).toBeVisible({ timeout: 15_000 });
    expect(await touching(page)).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath('step-1.png') });
    await card.locator('.tour-next').click();
    await waitSimTime(page, '07:27:05');
    await expect(card.getByRole('heading')).toHaveText('Kereta di peron');
    await expect.poll(() => cameraEye(page)).toEqual(PRESETS['arrival-2'].eye);
    const x = () => page.evaluate(() => window.__viewer!.trainX('TS-01'));
    const before = (await x())!;
    expect(before, 'in sight').toBeGreaterThan(-60);
    expect(before, 'still rolling in').toBeLessThan(0);
    await page.screenshot({ path: testInfo.outputPath('step-2-rolls-in.png') });
    await expect.poll(x).toBeCloseTo(0, 1);
    await waitSimTime(page, '07:27:20');
    expect(await figures(page, '2')).toBeGreaterThan(0);
    await page.screenshot({ path: testInfo.outputPath('step-2-doors.png') });
  });

  test('title in both languages; the icons are there', async ({ page }) => {
    await open(page, PEAK);
    await expect(page).toHaveTitle('Tampilan 3D · Bundaran HI · MRT3D Sim');
    await page.locator('.lang-button').click();
    await page.getByRole('menuitemradio', { name: 'English' }).click();
    await expect(page).toHaveTitle('3D view · Bundaran HI · MRT3D Sim');
    for (const icon of ['/favicon.svg', '/favicon.ico']) {
      const response = await page.request.get(icon);
      expect(response.headers()['content-type'], icon).toContain('image/');
    }
  });
});
