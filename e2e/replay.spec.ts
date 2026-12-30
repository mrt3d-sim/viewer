import AxeBuilder from '@axe-core/playwright';
import type { Page, WebSocketRoute } from '@playwright/test';
import { PRESETS } from '../src/camera/presets';
import type { Schemas, Snapshot } from '../src/contracts/types';
import { cameraEye, catalog, expect, expectOneLineDisclaimer, facilityOutage, gotoViewer, setLang, snapshotAt, test, toSeconds, waitScene, waitSimTime, withOutages } from './helpers';

// Live build: real time without a click at any hour, and the way to the recordings, of the peak hour and of a car-free Sunday, and back.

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
/** `?replay=` is the second in which the recording began. This one stands at 07:22:30; with a fixed number it would stand anywhere, and for 8 of its 55 minutes a message is up. */
const began = () => Math.floor(Date.now() / 1000) - 27.5 * 60;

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

/** The recordings the page asks for. */
function askedFor(page: Page): string[] {
  const urls: string[] = [];
  page.on('request', (r) => void (r.url().endsWith('.ndjson') && urls.push(r.url())));
  return urls;
}

/** Recordings stay on their way until the returned function is called, and then do not come. */
async function loseRecordings(page: Page): Promise<() => void> {
  let fail: () => void = () => undefined;
  const answer = new Promise<void>((resolve) => (fail = resolve));
  await page.route('**/mock/*.ndjson', async (r) => {
    await answer;
    await r.fulfill({ status: 503 });
  });
  return () => fail();
}

const search = (page: Page, name = 'replay') => page.evaluate((n) => new URLSearchParams(location.search).get(n), name);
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

    test('closed: real time without a click, and it says so; nobody is at the entrance or on the concourse', async ({ page }, testInfo) => {
      const recordings = askedFor(page);
      const api = await open(page, CLOSED);
      await expect(bar(page)).toContainText('Stasiun tutup');
      await expect(page.locator('.mode-label:visible')).toHaveText('Waktu nyata');
      await expect.poll(async () => [await figures(page, 'entrance'), await figures(page, 'concourse'), await figures(page, 'wheelchair')]).toEqual([0, 0, 0]);
      expect(await search(page)).toBeNull();
      expect(api.sockets).toHaveLength(1);
      expect(recordings).toEqual([]);
      await page.waitForTimeout(2600);
      await page.screenshot({ path: testInfo.outputPath('closed.png') });
    });

    test('there and back: the address, the label and the dashboard link follow; one source at a time', async ({ page }, testInfo) => {
      const recordings = askedFor(page);
      const api = await open(page, NOON);
      await expect(bar(page)).toContainText('Stasiun sedang sepi');
      await expect(page.locator('.clock-sim')).toHaveText('12.00.00 WIB');
      expect(await dashboardReplay(page)).toBeNull();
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
      await expect.poll(async () => Math.abs(Date.now() / 1000 - t0 - ((await simSeconds(page)) - toSeconds('06:55:00')))).toBeLessThan(2);
      const { violations } = await new AxeBuilder({ page }).include('.replay-bar').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      expect(violations).toEqual([]);

      api.state = real({ sim_time: '12:00:30' });
      if (viewport.width < 600) {
        const clock = page.getByRole('button', { name: /^Jam / });
        await clock.click();
        const back = page.locator('.mode-choice').getByRole('button', { name: 'Lihat waktu nyata' });
        expect((await back.boundingBox())!.height, 'touch target').toBeGreaterThanOrEqual(44);
        await back.click();
        await expect(clock).toBeFocused();
        await expect(page.locator('.mode-explainer')).toHaveCount(0);
      } else {
        await button.click();
      }
      await expect(page.locator('.clock-sim')).toHaveText('12.00.30 WIB');
      await expect(bar(page)).toContainText('Stasiun sedang sepi');
      expect(await search(page)).toBeNull();
      expect(await dashboardReplay(page)).toBeNull();
      expect(api.sockets).toHaveLength(2);
      expect(recordings).toHaveLength(1);
    });

    test('the recording: people at the entrance, trains, and what it is; those on the platform once the camera is down there', async ({ page }, testInfo) => {
      const api = await open(page, NOON, { replay: began() });
      const first = await people(page);
      expect(first).toBeGreaterThan(20);
      await expect(bar(page)).toContainText('Rekaman jam sibuk · hari kerja');
      await expect(page.locator('.mode-label:visible')).toHaveText(RECORDING);
      await expect.poll(() => people(page)).toBeGreaterThan(first);
      // Those who stand; the others walk there.
      await expect.poll(() => figures(page, 'entrance')).toBe(11);
      await expect.poll(() => figures(page, 'wheelchair')).toBeGreaterThan(0);
      for (const id of ['TS-15', 'TS-16']) expect(await page.evaluate((t) => window.__viewer!.trainX(t), id), id).toBeCloseTo(0, 1);
      expect(api.sockets).toHaveLength(0);
      expect(await touching(page)).toEqual([]);
      await expect(bar(page)).toBeInViewport({ ratio: 1 });
      await expectOneLineDisclaimer(page.locator('.disclaimer-bar'), 'id');
      await page.waitForTimeout(2600);
      await page.screenshot({ path: testInfo.outputPath('recording.png') });
      // The street hides the platform below it, and its people with it.
      expect(await figures(page, '1')).toBe(0);
      await page.evaluate(() => window.__viewer!.preset('platform'));
      await expect.poll(() => figures(page, '1')).toBeGreaterThan(0);
    });
  });
}

for (const width of [360, 390]) {
  for (const lang of ['id', 'en'] as const) {
    test(`${width} px, ${lang}: bar and mode chip are whole`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 740 });
      await setLang(page, lang);
      const text = catalog(lang);
      for (const [name, query, chip, words] of [
        ['recording', { replay: began() }, 'mode.peak', 'replay.on'],
        ['sunday', { carfree: 1 }, 'mode.sunday', 'replay.sunday'],
        ['quiet', {}, 'mode.realtime', 'replay.quiet'],
      ] as const) {
        await open(page, NOON, { ...query, world: 1 });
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
        await page.screenshot({ path: testInfo.outputPath(`${name}.png`) });
      }
    });
  }
}

for (const lang of ['id', 'en'] as const) {
  test(`a phone with the bars of its browser, ${lang}: under the bar and without it the floors and the tools of the camera are free above the sheet at rest`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 553 });
    await setLang(page, lang);
    /** The buttons that something else lies on, or that are too low to press. */
    const covered = () =>
      page.locator('.floor-switch > button, .cam-tool:visible').evaluateAll((buttons) =>
        buttons.filter((button) => {
          const r = button.getBoundingClientRect();
          return r.height < 24 || [r.top + 2, r.bottom - 2].some((y) => !button.contains(document.elementFromPoint(r.left + r.width / 2, y)));
        }).map((button) => button.textContent || button.getAttribute('aria-label')),
      );
    for (const [state, query] of [[NOON, { replay: began() }], [NOON, {}], [withOutages(PEAK, []), {}]] as [Snapshot, Record<string, number>][]) {
      await open(page, state, query);
      const under = state === NOON;
      await expect(bar(page)).toBeVisible({ visible: under });
      for (const [text, read] of [['', ''], ['larger', ''], ['larger', 'easy']])
        for (const [width, height] of [[375, 553], [320, 568], [360, 640], [390, 664]] as const) {
          await page.evaluate(([text, read]) => {
            const { sharePref } = window as unknown as { sharePref(name: string, value: string): void };
            sharePref('text', text!);
            sharePref('read', read!);
          }, [text, read]);
          await page.setViewportSize({ width, height });
          await expect.poll(covered, `${width}x${height} ${text} ${read}`).toEqual([]);
          // In the usual look the chart waits only where the bar needs its place.
          if (!text && !read) await expect(page.locator('.sheet-peek .occupancy-strip')).toBeVisible({ visible: !under || height >= 660 });
        }
    }
  });
}

for (const lang of ['id', 'en'] as const) {
  test(`a phone with the bars of its browser, ${lang}: a toast of two lines is whole under the bar`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 664 });
    await setLang(page, lang);
    await open(page, withOutages(NOON, [facilityOutage('LFT-1', 'critical', 1)]));
    await expect(bar(page)).toBeVisible();
    for (const [width, height] of [[390, 664], [375, 667], [360, 600]] as const) {
      await page.setViewportSize({ width, height });
      await expect(page.locator('.toast'), `${width} x ${height}`).toBeInViewport({ ratio: 1 });
    }
  });
}

test.describe('1280x800', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('07:30 on a weekday needs no bar; the clock leads to the recording all the same', async ({ page }) => {
    const api = await open(page, PEAK);
    await expect(page.locator('.clock-sim')).toHaveText('07.30.00 WIB');
    await expect(page.locator('.mode-label:visible')).toHaveText('Waktu nyata');
    await expect(bar(page)).toHaveCount(0);
    api.sockets[0]!.send(JSON.stringify(real({ sim_time: '09:00:00', seq: BASE.seq + 1 })));
    await expect(bar(page)).toContainText('Stasiun sedang sepi');
    api.sockets[0]!.send(JSON.stringify(real({ sim_time: '07:30:01', seq: BASE.seq + 2 })));
    await expect(bar(page)).toHaveCount(0);
    await page.getByRole('button', { name: /^Jam / }).click();
    await page.getByRole('dialog', { name: 'Waktu nyata' }).getByRole('button', { name: 'Lihat jam sibuk' }).click();
    await expect(page.locator('.mode-label:visible')).toHaveText(RECORDING);
    await expect(bar(page)).toContainText('Rekaman jam sibuk');
  });

  test('the clock leads to the car-free Sunday, which has a link of its own and no part in the dashboard', async ({ page }, testInfo) => {
    // The streets twice, in software on CI, where some machines are half as fast as others: before and after the choice.
    test.setTimeout(300_000);
    const recordings = askedFor(page);
    await open(page, NOON, { world: 1 });
    await page.getByRole('button', { name: /^Jam / }).click();
    await page.getByRole('dialog', { name: 'Waktu nyata' }).getByRole('button', { name: 'Car Free Day, Minggu pagi' }).click();
    await expect(page.locator('.mode-label:visible')).toHaveText('Rekaman Minggu');
    await expect(bar(page)).toContainText('Rekaman · Car Free Day sampai 10.00');
    await expect(page.locator('.clock-sim')).toHaveText(/^07\.2[2-4]\.\d\d WIB$/);
    await expect(page.locator('main, body').first()).toContainText('Sekarang Car Free Day: sampai pukul 10.00');
    const t0 = await search(page, 'carfree');
    expect(await search(page)).toBeNull();
    expect(await dashboardReplay(page)).toBeNull();
    expect(recordings.map((url) => url.split('/').at(-1))).toEqual(['bhi-sunday-car-free.ndjson']);
    // The placeholder scene of CI has no figures.
    if (await page.evaluate(() => window.__viewer!.assetsMode === 'manifest')) await expect.poll(() => page.evaluate(() => window.__viewer!.streets().people), 'people are on the road').toBeGreaterThan(10);
    await page.screenshot({ path: testInfo.outputPath('sunday.png') });
    await gotoViewer(page, { carfree: t0! });
    await expect(page.locator('.mode-label:visible')).toHaveText('Rekaman Minggu');
    expect(await search(page, 'carfree')).toBe(t0);
    await bar(page).getByRole('button', { name: 'Lihat waktu nyata' }).click();
    await expect(page.locator('.clock-sim')).toHaveText('12.00.00 WIB');
    expect(await search(page, 'carfree')).toBeNull();
  });

  test('as text only the recording runs too, and a train is announced', async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'mrt3d_prefs', value: 'view=text', url: baseURL! }]);
    await serve(page, NOON);
    await gotoViewer(page, { replay: Math.round(Date.now() / 1000) - 28 * 60 });
    await expect(page.locator('.mode-label:visible')).toHaveText(RECORDING);
    const seen = toSeconds((await page.locator('.clock-sim .num').innerText()).replaceAll('.', ':'));
    await expect.poll(async () => toSeconds((await page.locator('.clock-sim .num').innerText()).replaceAll('.', ':')) - seen, { message: 'the clock runs' }).toBeGreaterThanOrEqual(3);
    // TS-15 leaves at 07:24:10; a link to 07:24:00 saves the wait.
    await gotoViewer(page, { replay: Math.round(Date.now() / 1000) - 29 * 60 });
    await expect(page.locator('.announcer')).toContainText('Kereta TS-15 berangkat dari jalur 2.', { timeout: 30_000 });
    await expect(page.locator('canvas')).toHaveCount(0);
  });

  test('640 px, a laptop at 200 %, and the widths up to 900 px: the header keeps one row and every button, with the label of each recording', async ({ page, context, baseURL }) => {
    await serve(page, NOON);
    for (const [lang, recording, label] of [['id', 'replay', 'mode.peak'], ['en', 'replay', 'mode.peak'], ['id', 'carfree', 'mode.sunday'], ['en', 'carfree', 'mode.sunday']] as const) {
      await context.addCookies([{ name: 'mrt3d_prefs', value: `lang=${lang}&view=text`, url: baseURL! }]);
      await gotoViewer(page, { [recording]: began() });
      await expect(page.locator('.mode-label:visible')).toHaveText(catalog(lang)[label]!);
      for (const size of ['', 'large', 'larger', ', easy', 'larger, easy']) {
        const [text, read = ''] = size.split(', ');
        await page.evaluate(([text, read]) => {
          const { sharePref } = window as unknown as { sharePref(name: string, value: string): void };
          sharePref('text', text!);
          sharePref('read', read!);
        }, [text, read]);
        for (const width of [640, 760, 780, 840, 900]) {
          await page.setViewportSize({ width, height: 400 });
          const header = await page.evaluate(() => ({
            height: document.querySelector('.header')!.getBoundingClientRect().height,
            right: Math.max(...Array.from(document.querySelectorAll('.header :is(a, button)'), (el) => el.getBoundingClientRect().right)),
          }));
          expect.soft(header.height, `${width} px, ${recording}, ${lang}, ${size || 'normal'}`).toBeLessThan(60);
          expect.soft(header.right, `${width} px, ${recording}, ${lang}, ${size || 'normal'}`).toBeLessThanOrEqual(width);
        }
      }
    }
  });

  test('a recording on its way says so, and one that does not load too; real time stays on screen', async ({ page }) => {
    const fail = await loseRecordings(page);
    const recordings = askedFor(page);
    await open(page, PEAK);
    await expect(bar(page)).toHaveCount(0);
    for (let press = 0; press < 2; press++) {
      await page.getByRole('button', { name: /^Jam / }).click();
      await page.locator('.mode-choice').getByRole('button', { name: 'Lihat jam sibuk' }).click();
      await expect(bar(page)).toContainText('Rekaman sedang dimuat');
    }
    fail();
    await expect(bar(page)).toContainText('Rekaman tidak bisa dimuat');
    expect(recordings).toHaveLength(1);
    await expect(page.locator('.clock-sim')).toHaveText('07.30.00 WIB');
    await expect(bar(page)).toHaveCount(0, { timeout: 12_000 });
  });

  test('beside the tour a low window keeps the bar only while a recording is on its way or did not come', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 400 });
    await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }));
    const fail = await loseRecordings(page);
    await open(page, CLOSED);
    const card = page.locator('.tour');
    await expect(card).toBeVisible({ timeout: 15_000 });
    await expect(bar(page)).toBeHidden();
    await card.locator('.tour-next').click();
    await card.getByRole('button', { name: 'Lihat jam sibuk' }).click();
    await expect(bar(page).getByText('Rekaman sedang dimuat')).toBeVisible();
    await expect.poll(() => touching(page)).toEqual([]);
    fail();
    await expect(bar(page).getByText('Rekaman tidak bisa dimuat')).toBeVisible();
    await expect.poll(() => touching(page)).toEqual([]);
    await expect(bar(page)).toBeHidden({ timeout: 12_000 });
  });

  test('a link with t0 shows the same second in two tabs, never asks the api, and finds its train', async ({ page, context }) => {
    const t0 = Math.floor(Date.now() / 1000) - 20 * 60;
    const api = await open(page, NOON, { replay: t0, focus: 'TS-15' });
    await expect(page.locator('.popup-anchor[data-target="train:TS-15"]')).toBeVisible();
    expect(api.sockets).toHaveLength(0);
    const other = await context.newPage();
    await open(other, NOON, { replay: t0 });
    // A slow machine answers for the one tab later than for the other.
    await expect.poll(async () => { const [a, b] = await Promise.all([simSeconds(page), simSeconds(other)]); return Math.abs(a - b); }).toBeLessThanOrEqual(1);
    expect(await dashboardReplay(page)).toBe(String(t0));
  });

  test('the tour of a closed station says so, and leads to a platform where a train rolls in', async ({ page }, testInfo) => {
    await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }));
    await open(page, CLOSED);
    const card = page.locator('.tour');
    await expect(card).toBeVisible({ timeout: 15_000 });
    expect(await touching(page)).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath('step-1.png') });
    await card.locator('.tour-next').click();
    await expect(card).toContainText('Stasiun sedang tutup');
    await expect.poll(() => cameraEye(page)).toEqual(PRESETS.platform.eye);
    await page.screenshot({ path: testInfo.outputPath('step-2-closed.png') });
    await card.getByRole('button', { name: 'Lihat jam sibuk' }).click();
    await expect(card.locator('.tour-next')).toBeFocused();
    await waitSimTime(page, '07:27:00');
    await expect(card).toContainText('Kereta tiba dan berangkat di dua jalur');
    await expect(card.getByRole('heading')).toHaveText('Kereta di peron');
    await expect.poll(() => cameraEye(page)).toEqual(PRESETS['arrival-2'].eye);
    const x = () => page.evaluate(() => window.__viewer!.trainX('TS-01'));
    const before = (await x())!;
    expect(before, 'in sight').toBeGreaterThan(-60);
    expect(before, 'still rolling in').toBeLessThan(0);
    await page.screenshot({ path: testInfo.outputPath('step-2-rolls-in.png') });
    await waitSimTime(page, '07:27:20');
    expect(await x()).toBe(0);
    expect(await figures(page, '2')).toBeGreaterThan(0);
    await page.screenshot({ path: testInfo.outputPath('step-2-doors.png') });
  });

  test('the tour with no train near says when the next one comes and looks at its track; the card stays as it is when it does', async ({ page }, testInfo) => {
    await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }));
    const platforms = BASE.platforms.map((p) => ({ ...p, next_departure: p.track === 1 ? '12:20:00' : '12:13:30' }));
    const api = await open(page, real({ sim_time: '12:03:20', trains: [], platforms }));
    const card = page.locator('.tour');
    await expect(card).toBeVisible({ timeout: 15_000 });
    await card.locator('.tour-next').click();
    await expect(card).toContainText('Kereta berikutnya tiba pukul 12.06.');
    await expect.poll(() => cameraEye(page)).toEqual(PRESETS['arrival-2'].eye);
    const before = await card.boundingBox();
    await page.screenshot({ path: testInfo.outputPath('step-2-wait.png') });
    const trains = [{ ...BASE.trains[0]!, id: 'TS-30', track: 2 as const, state: 'approaching' as const, scheduled_departure: '12:13:30' }];
    api.sockets[0]!.send(JSON.stringify(real({ sim_time: '12:05:00', seq: BASE.seq + 1, trains, platforms })));
    await expect(page.locator('.clock-sim')).toHaveText('12.05.00 WIB');
    expect(await card.boundingBox()).toEqual(before);
    const offer = card.getByRole('button', { name: 'Lihat jam sibuk' });
    await expect(offer).toBeVisible();

    // In a low window the bar waits until the tour ends, and larger words scroll under the buttons of the card: the keyboard brings this one above them.
    await expect(bar(page)).toBeVisible();
    await page.evaluate(() => (window as unknown as { sharePref(name: string, value: string): void }).sharePref('text', 'larger'));
    await page.setViewportSize({ width: 640, height: 360 });
    await expect(bar(page)).toBeHidden();
    await card.locator('.tour-next').focus();
    await page.keyboard.press('Shift+Tab');
    await expect(offer).toBeFocused();
    await expect.poll(async () => { const [a, b] = await Promise.all([offer, card.locator('.tour-buttons')].map((l) => l.boundingBox())); return b!.y - a!.y - a!.height; }).toBeGreaterThanOrEqual(0);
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
