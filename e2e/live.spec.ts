import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { APIRequestContext, Browser, Page } from '@playwright/test';
import type { Schemas, Snapshot } from '../src/contracts/types';
import { trainCentreX } from '../src/trains/trackMath';
import {
  clickTrain,
  DISCLAIMER_EN,
  DISCLAIMER_ID,
  expect,
  goHookView,
  goPreset,
  markerSettledAt,
  openViewer,
  popup,
  setLang,
  simTime,
  test,
  toSeconds,
  watchMarker,
} from './helpers';

// Opt-in (LIVE_API=1) against the compose stack. Paths and bodies: ../platform/contracts/openapi.yaml.
// Dashboard selectors: ../dashboard/src/{controls,panels,components}.
const API_HOST = 'http://localhost:8080';
const API = `${API_HOST}/api/v1`;
const API_STREAM = 'ws://localhost:8080/api/v1/stream';
const VIEWER = 'http://localhost:5174';
const DASHBOARD = 'http://localhost:5173';
const PLATFORM_DIR = fileURLToPath(new URL('../../platform/', import.meta.url));
const NFR07_MS = 2000;
/** PRD NFR-07: five trials, at any speed. */
const NFR07_TRIALS = 5;
const NFR07_SPEEDS = [1, 60];
const RECONNECT_MS = 10_000;
const ESC_P2 = 'Eskalator 2, peron';
/** Every id the contract allows (TrainId: TS-01 to TS-16), to see a train only the viewer has. */
const TRAIN_IDS = Array.from({ length: 16 }, (_, i) => `TS-${String(i + 1).padStart(2, '0')}`);
/** The body of `make demo-reset`. */
const DEMO: Schemas['ResetRequest'] = { seed: 42, day_type: 'weekday', time: '06:55:00', multiplier: 1 };

test.use({ viewport: { width: 1280, height: 800 } });
test.describe.configure({ mode: 'serial', retries: 0, timeout: 120_000 });

/** Set once this worker's preflight has passed. Nothing is reset before that, afterAll included. */
let verified = false;
/** The api restart in flight; settles with its error instead of rejecting. */
let restarting: Promise<Error | null> | null = null;

async function control(request: APIRequestContext, path: string, data?: object): Promise<Schemas['ControlResult']> {
  const res = await request.post(`${API}/control/${path}`, data ? { data } : {});
  expect(res.ok(), `POST ${path}: ${res.status()}`).toBe(true);
  return (await res.json()) as Schemas['ControlResult'];
}

async function state(request: APIRequestContext): Promise<Snapshot> {
  const res = await request.get(`${API}/state`, { timeout: 2000 });
  expect(res.ok(), `GET state: ${res.status()}`).toBe(true);
  return (await res.json()) as Snapshot;
}

async function apiReady(request: APIRequestContext): Promise<boolean> {
  try {
    const res = await request.get(`${API_HOST}/readyz`, { timeout: 2000 });
    return res.ok() && ((await res.json()) as { status?: string }).status === 'ready';
  } catch {
    return false;
  }
}

/** Waits for a restart in flight and for the api to be ready again. */
async function settleApi(request: APIRequestContext): Promise<void> {
  if (restarting) await restarting;
  await expect.poll(() => apiReady(request), { message: 'api ready', timeout: 60_000 }).toBe(true);
}

function connection(page: Page) {
  return page.locator('.mode-label');
}

/** The viewer's sim clock, or the dashboard's (its own header until dashboard step 3.1). */
function clockOf(p: Page): string {
  return new URL(p.url()).port === '5173' ? '.sign-clock' : '.clock-sim';
}

async function expectLive(page: Page): Promise<void> {
  // The viewer's demo runs read "Simulasi N×" (decision 111); the dashboard keeps "Langsung" until its step 3.1.
  await expect(connection(page)).toHaveText(new URL(page.url()).port === '5173' ? 'Langsung' : /^(Simulasi \d+×|Dijeda)$/, { timeout: 15_000 });
}

async function prepareDashboard(page: Page): Promise<void> {
  await page.addInitScript(() => {
    sessionStorage.setItem('splashSeen', '1');
    localStorage.setItem('lang', 'id');
  });
}

async function openDashboard(viewer: Page): Promise<Page> {
  const page = await viewer.context().newPage();
  await prepareDashboard(page);
  await page.goto(DASHBOARD);
  await expectLive(page);
  return page;
}

/**
 * Read-only. Refuses to go on unless the api is ready and both ports serve this project's built apps, in live
 * mode, streaming from the api that the tests will reset.
 */
async function preflight(browser: Browser, request: APIRequestContext): Promise<void> {
  expect(await apiReady(request), `${API_HOST}/readyz is not ready`).toBe(true);
  expect((await state(request)).station_id, 'api station').toBe('BHI');

  const builds = [
    { url: VIEWER, script: 'src="/app/index-', only: '.scene-slot canvas' },
    { url: DASHBOARD, script: 'src="/assets/index-', only: '[data-area=controls]' },
  ];
  for (const { url, script, only } of builds) {
    const html = await (await request.get(`${url}/`, { timeout: 5000 })).text();
    expect(html, `${url} is not this project's build`).toContain(script);
    expect(html, `${url} is a development server`).not.toContain('/@vite/client');

    const page = await browser.newPage({ baseURL: url, viewport: { width: 1280, height: 800 } });
    try {
      const sockets: string[] = [];
      page.on('websocket', (ws) => sockets.push(ws.url()));
      if (url === VIEWER) {
        await setLang(page, 'id');
        await openViewer(page); // also needs this viewer's test hooks
      } else {
        await prepareDashboard(page);
        await page.goto(url);
        await expect(page.getByRole('combobox', { name: 'Pilih fasilitas', exact: true })).toBeEnabled();
      }
      await expect(page.locator(only).first()).toBeVisible();
      await expect(page.getByText(DISCLAIMER_EN, { exact: true }).or(page.getByText(DISCLAIMER_ID, { exact: true })).first()).toBeVisible();
      await expectLive(page);
      expect(sockets, `${url} streams from the api under test`).toContain(API_STREAM);
    } finally {
      await page.close();
    }
  }
}

test.beforeAll(async ({ browser, request }) => {
  await preflight(browser, request);
  verified = true;
});

test.beforeEach(async ({ request, page }) => {
  await settleApi(request);
  await control(request, 'reset', DEMO);
  await setLang(page, 'id');
});

// afterAll also runs when the preflight refused: it must not touch that stack.
test.afterAll(async ({ request }) => {
  if (!verified) return;
  await settleApi(request);
  await control(request, 'reset', DEMO);
});

test('HUD clock equals the advancing dashboard clock within one tick (VIEW-12, DASH-09)', async ({ page }) => {
  await openViewer(page);
  const dashboard = await openDashboard(page);
  const pages = [page, dashboard];
  for (const p of pages) {
    await expectLive(p);
    await expect(p.locator(clockOf(p))).toHaveText(/^\d\d[:.]\d\d[:.]\d\d( WIB)?$/);
  }

  const samples: number[][] = [];
  for (let i = 0; i < 5; i++) {
    const texts = await Promise.all(pages.map((p) => p.locator(clockOf(p)).textContent()));
    const [viewer, other] = texts.map((t) => toSeconds(t!.replace(' WIB', '').replaceAll('.', ':')));
    expect(Math.abs(viewer! - other!), 'clocks within one tick').toBeLessThanOrEqual(1);
    samples.push([viewer!, other!]);
    await page.waitForTimeout(1000);
  }
  for (const [i, name] of ['viewer', 'dashboard'].entries()) {
    expect(samples.at(-1)![i], `${name} clock advances`).toBeGreaterThan(samples[0]![i]!);
  }
  for (const p of pages) await expectLive(p);
});

interface DashboardTimes {
  click: number;
  rows: { out: boolean; at: number }[];
}

/** Records, on the dashboard, when a button was clicked and when ESC-P2's facility row changed on screen. */
async function watchDashboard(dashboard: Page): Promise<void> {
  await dashboard.evaluate((name) => {
    const log = { click: 0, rows: [] as { out: boolean; at: number }[] };
    Object.assign(window, { __nfr07: log });
    const isOut = (): boolean | null => {
      for (const row of Array.from(document.querySelectorAll('[data-area=facilities] .facility-row'))) {
        if (row.querySelector('span')?.textContent !== name) continue;
        return row.querySelector('.status-badge')?.textContent === 'Tidak beroperasi';
      }
      return null;
    };
    document.addEventListener(
      'click',
      (e) => {
        if ((e.target as Element).closest('[data-area=controls] button')) log.click = Date.now();
      },
      true,
    );
    let last = isOut();
    new MutationObserver(() => {
      const out = isOut();
      if (out === null || out === last) return;
      last = out;
      // Painted by the second frame after the change.
      requestAnimationFrame(() => requestAnimationFrame(() => log.rows.push({ out, at: Date.now() })));
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  }, ESC_P2);
}

/** Clicks the dashboard's own button; ms from that click until each UI shows the change. */
async function clickAndTime(
  viewer: Page,
  dashboard: Page,
  button: ReturnType<Page['locator']>,
  out: boolean,
): Promise<{ viewer: number; dashboard: number }> {
  await expect(button).toBeEnabled();
  await expect(button).not.toHaveAttribute('aria-disabled', 'true');
  await dashboard.evaluate(() => {
    const log = (window as unknown as { __nfr07: DashboardTimes }).__nfr07;
    log.click = 0;
    log.rows.length = 0;
  });
  await button.click();
  const times = () => dashboard.evaluate(() => (window as unknown as { __nfr07: DashboardTimes }).__nfr07);
  const clickedAt = (await times()).click;
  expect(clickedAt, 'the dashboard button was clicked').toBeGreaterThan(0);

  let viewerAt: number | null = null;
  let dashboardAt: number | null = null;
  await expect
    .poll(
      async () => {
        viewerAt ??= await markerSettledAt(viewer, out, clickedAt);
        dashboardAt ??= (await times()).rows.find((r) => r.out === out && r.at >= clickedAt)?.at ?? null;
        return viewerAt !== null && dashboardAt !== null;
      },
      // Longer than the limit, so that a miss reports its time.
      { message: `outage ${out ? 'shown' : 'cleared'} in both UIs`, intervals: [100], timeout: 10_000 },
    )
    .toBe(true);
  return { viewer: viewerAt! - clickedAt, dashboard: dashboardAt! - clickedAt };
}

for (const speed of NFR07_SPEEDS) {
  test(`dashboard inject and clear reach both UIs within 2 s at ${speed}x (NFR-07)`, async ({ page }) => {
    await openViewer(page);
    await expectLive(page);
    const dashboard = await openDashboard(page);
    const controls = dashboard.locator('[data-area=controls]');
    await controls.getByRole('radio', { name: `${speed}×`, exact: true }).click();
    await expect(page.locator('.mode-label')).toHaveText(`Simulasi ${speed}×`);
    await expect(dashboard.locator('.sign-status .sign-num')).toHaveText(`${speed}×`);

    await goHookView(page, 'incident', 'ESC-P2');
    await watchMarker(page);
    const before = Date.now();
    await expect.poll(() => markerSettledAt(page, false, before), { message: 'no marker before' }).not.toBeNull();
    const row = dashboard
      .locator('[data-area=facilities] .facility-row')
      .filter({ has: dashboard.getByText(ESC_P2, { exact: true }) });
    await expect(row.locator('.status-badge')).toHaveText('Beroperasi');

    await controls.getByRole('combobox', { name: 'Pilih fasilitas', exact: true }).selectOption('ESC-P2');
    const inject = controls.getByRole('button', { name: 'Matikan fasilitas', exact: true });
    const clear = controls.getByRole('button', { name: `Hapus insiden: ${ESC_P2}`, exact: true });
    await watchDashboard(dashboard);

    for (let trial = 1; trial <= NFR07_TRIALS; trial++) {
      for (const [action, button, out] of [['inject', inject, true], ['clear', clear, false]] as const) {
        const ms = await clickAndTime(page, dashboard, button, out);
        console.log(`NFR-07 ${speed}x trial ${trial} ${action}: viewer ${ms.viewer} ms, dashboard ${ms.dashboard} ms`);
        expect(ms.viewer, `${action}: 3D view`).toBeLessThanOrEqual(NFR07_MS);
        expect(ms.dashboard, `${action}: dashboard`).toBeLessThanOrEqual(NFR07_MS);
      }
    }
  });
}

test('paused train popup equals the dashboard row (VIEW-05)', async ({ page, request }) => {
  await openViewer(page);
  const dashboard = await openDashboard(page);
  await page.bringToFront();
  await goPreset(page, 'platform');
  const jump: Schemas['JumpRequest'] = { time: '06:58:30' };
  await control(request, 'jump', jump);
  await control(request, 'pause');
  await expect(page.locator('.mode-label')).toHaveText('Dijeda');

  const paused = await state(request);
  const train = paused.trains.find((t) => trainCentreX(t.position_m) === 0);
  expect(train, 'a train stands at the platform').toBeDefined();
  await expect.poll(() => simTime(page)).toBe(paused.sim_time);
  await expect(dashboard.locator('.sign-clock')).toHaveText(paused.sim_time);
  await expect.poll(() => page.evaluate((id) => window.__viewer?.trainX(id) ?? null, train!.id)).toBe(0);
  await clickTrain(page, train!.id, train!.track);

  const box = popup(page, `train:${train!.id}`);
  await expect(box).toBeVisible();
  const cells = dashboard
    .getByRole('row')
    .filter({ has: dashboard.getByRole('rowheader', { name: train!.id, exact: true }) })
    .locator('td');
  await expect(cells).toHaveCount(4);
  const [status, track, load, delay] = await cells.allTextContents();
  await expect(box.locator('dd')).toHaveText([load!, status!, track!, delay!]);
});

/** Keeps every connection word the badge shows; a short drop falls between polls. */
async function watchConnection(page: Page): Promise<void> {
  await connection(page).evaluate((badge) => {
    const words: string[] = [];
    Object.assign(window, { __connection: words });
    const host = badge.closest('.mode-chip')!;
    new MutationObserver(() => {
      const word = host.querySelector('.mode-label')?.textContent;
      if (word && word !== words.at(-1)) words.push(word);
    }).observe(host, { subtree: true, childList: true, characterData: true });
  });
}

/** '' once the viewer shows a running or paused simulation and exactly the api's state, else what is still missing. */
async function resyncProblem(page: Page, request: APIRequestContext, beforeRestart: string): Promise<string> {
  const view = await page.evaluate((ids) => {
    const trains: Record<string, number> = {};
    for (const id of ids) {
      const x = window.__viewer?.trainX(id);
      if (x != null) trains[id] = x;
    }
    return {
      words: (window as unknown as { __connection: string[] }).__connection,
      badge: document.querySelector('.mode-label')?.textContent,
      time: window.__viewer?.simTime(),
      trains,
    };
  }, TRAIN_IDS);
  if (!view.words.includes('Terputus · mencoba lagi')) return 'the restart has not disconnected the viewer';
  if (!/^(Simulasi|Dijeda)/.test(view.badge ?? '')) return `badge ${view.badge}`;

  try {
    const s = await state(request);
    if (!s.clock.paused) {
      // Positions can only be compared exactly on a still clock.
      await request.post(`${API}/control/pause`, { timeout: 2000 });
      return 'pausing';
    }
    if (view.time !== s.sim_time) return `clock ${view.time}, api ${s.sim_time}`;
    if (s.sim_time <= beforeRestart) return 'the clock has not moved past the restart';
    const expected = s.trains.map((t) => t.id).sort();
    const shown = Object.keys(view.trains).sort();
    if (expected.length === 0 || shown.join() !== expected.join()) return `trains ${shown}, api ${expected}`;
    for (const t of s.trains) {
      const x = view.trains[t.id]!;
      if (Math.abs(x - trainCentreX(t.position_m)) >= 0.01) return `${t.id} at ${x}, api ${trainCentreX(t.position_m)}`;
    }
    return '';
  } catch (e) {
    return `api: ${String(e).split('\n')[0]}`;
  }
}

test('recovers with correct state within 10 s of an api restart (VIEW-14)', async ({ page, request }) => {
  await openViewer(page);
  await expectLive(page);
  await expect.poll(() => simTime(page)).not.toBe('');
  await watchConnection(page);
  const beforeRestart = await simTime(page);

  const restartedAt = Date.now();
  restarting = promisify(execFile)('docker', ['compose', 'restart', 'api'], { cwd: PLATFORM_DIR }).then(
    () => null,
    (e: Error) => e,
  );
  try {
    // One deadline, from the restart, for the badge and the state together.
    await expect
      .poll(() => resyncProblem(page, request, beforeRestart), {
        message: 'recovered with correct state',
        intervals: [200],
        timeout: RECONNECT_MS,
      })
      .toBe('');
    const ms = Date.now() - restartedAt;
    console.log(`VIEW-14 recovered with correct state ${ms} ms after the restart began`);
    expect(ms).toBeLessThanOrEqual(RECONNECT_MS);
  } finally {
    await settleApi(request);
  }
  expect(await restarting, 'docker compose restart api').toBeNull();
});
