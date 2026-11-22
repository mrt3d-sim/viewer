import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { APIRequestContext, Page } from '@playwright/test';
import type { Schemas, Snapshot } from '../src/contracts/types';
import { trainCentreX } from '../src/trains/trackMath';
import {
  clickTrain,
  escalator2MarkerShown,
  expect,
  goPreset,
  openViewer,
  popup,
  setLang,
  simTime,
  test,
  toSeconds,
} from './helpers';

// Opt-in (LIVE_API=1) against the compose stack. Paths and bodies: ../platform/contracts/openapi.yaml.
const API = 'http://localhost:8080/api/v1';
const DASHBOARD = 'http://localhost:5173';
const PLATFORM_DIR = fileURLToPath(new URL('../../platform/', import.meta.url));
const NFR07_MS = 2000;
const RECONNECT_MS = 10_000;
/** The body of `make demo-reset`. */
const DEMO: Schemas['ResetRequest'] = { seed: 42, day_type: 'weekday', time: '06:55:00', multiplier: 1 };

test.use({ viewport: { width: 1280, height: 800 } });
test.describe.configure({ mode: 'serial', retries: 0, timeout: 120_000 });

async function control(request: APIRequestContext, path: string, data?: object): Promise<Schemas['ControlResult']> {
  const res = await request.post(`${API}/control/${path}`, data ? { data } : {});
  expect(res.ok(), `POST ${path}: ${res.status()}`).toBe(true);
  return (await res.json()) as Schemas['ControlResult'];
}

async function state(request: APIRequestContext): Promise<Snapshot> {
  const res = await request.get(`${API}/state`);
  expect(res.ok(), `GET state: ${res.status()}`).toBe(true);
  return (await res.json()) as Snapshot;
}

test.beforeEach(async ({ request, page }) => {
  await control(request, 'reset', DEMO);
  await setLang(page, 'id');
});

test.afterAll(async ({ request }) => {
  await control(request, 'reset', DEMO);
});

async function openDashboard(viewer: Page): Promise<Page> {
  const page = await viewer.context().newPage();
  await page.addInitScript(() => {
    sessionStorage.setItem('splashSeen', '1');
    localStorage.setItem('lang', 'id');
  });
  await page.goto(DASHBOARD);
  await expect(page.getByText('Terhubung', { exact: true })).toBeVisible();
  return page;
}

test('HUD clock equals the dashboard within one tick (VIEW-12, DASH-09)', async ({ page }) => {
  await openViewer(page);
  const dashboard = await openDashboard(page);
  for (const p of [page, dashboard]) await expect(p.locator('.sign-clock')).toHaveText(/^\d\d:\d\d:\d\d$/);
  for (let i = 0; i < 5; i++) {
    const [viewer, other] = await Promise.all([
      page.locator('.sign-clock').textContent(),
      dashboard.locator('.sign-clock').textContent(),
    ]);
    expect(Math.abs(toSeconds(viewer!) - toSeconds(other!))).toBeLessThanOrEqual(1);
    await page.waitForTimeout(1000);
  }
});

async function msUntilMarker(page: Page, shown: boolean, since: number): Promise<number> {
  while ((await escalator2MarkerShown(page)) !== shown) {
    expect(Date.now() - since, `marker ${shown ? 'visible' : 'gone'} in time`).toBeLessThanOrEqual(NFR07_MS);
  }
  return Date.now() - since;
}

test('injected outage is marked and cleared within 2 s (NFR-07)', async ({ page, request }) => {
  await openViewer(page);
  await goPreset(page, 'platform');
  expect(await escalator2MarkerShown(page), 'no marker before the incident').toBe(false);

  const injectedAt = Date.now();
  const spec: Schemas['IncidentSpec'] = { type: 'facility_out_of_service', facility_id: 'ESC-P2' };
  const ack = await control(request, 'incidents', spec);
  const shownMs = await msUntilMarker(page, true, injectedAt);
  expect(shownMs).toBeLessThanOrEqual(NFR07_MS);

  const clearedAt = Date.now();
  expect((await request.delete(`${API}/control/incidents/${ack.incident_id}`)).ok()).toBe(true);
  const goneMs = await msUntilMarker(page, false, clearedAt);
  expect(goneMs).toBeLessThanOrEqual(NFR07_MS);
  console.log(`NFR-07 marker visible after ${shownMs} ms, gone after ${goneMs} ms`);
});

test('paused train popup equals the dashboard row (VIEW-05)', async ({ page, request }) => {
  await openViewer(page);
  const dashboard = await openDashboard(page);
  await page.bringToFront();
  await goPreset(page, 'platform');
  const jump: Schemas['JumpRequest'] = { time: '06:58:30' };
  await control(request, 'jump', jump);
  await control(request, 'pause');
  await expect(page.locator('.sign-paused')).toBeVisible();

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

test('reconnects after an api restart and resyncs (VIEW-14)', async ({ page, request }) => {
  await openViewer(page);
  const badge = page.locator('.sign-status .status-badge');
  await expect(badge).toHaveText('Terhubung');
  const restart = promisify(execFile)('docker', ['compose', 'restart', 'api'], { cwd: PLATFORM_DIR });
  await expect(badge).toHaveText('Terputus', { timeout: 30_000 });
  const downAt = Date.now();
  await expect(badge).toHaveText('Terhubung', { timeout: RECONNECT_MS });
  console.log(`VIEW-14 reconnected ${Date.now() - downAt} ms after Terputus`);
  await restart;

  await control(request, 'pause');
  await expect
    .poll(
      async () => {
        const s = await state(request);
        const ids = s.trains.map((t) => t.id);
        const shown = await page.evaluate((list) => list.map((id) => window.__viewer?.trainX(id) ?? null), ids);
        const trainsMatch = s.trains.every((t, i) => {
          const x = shown[i];
          return x != null && Math.abs(x - trainCentreX(t.position_m)) < 0.01;
        });
        return trainsMatch && s.trains.length > 0 && (await simTime(page)) === s.sim_time;
      },
      { message: 'trains and clock match /api/v1/state', timeout: 15_000 },
    )
    .toBe(true);
});
