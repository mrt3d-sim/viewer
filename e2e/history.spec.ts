import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import type { History, Snapshot } from '../src/contracts/types';
import { expect, gotoViewer, setLang, snapshotAt, test, toSeconds, waitScene } from './helpers';

/** What `GET /api/v1/state?history=true` answers. */
type Past = Snapshot & { history: History };

// Live build. Every test starts with a new browser profile, and the strip is full as soon as it is there.
const past = (sim_time: string, file: string): Past => {
  const s = snapshotAt(sim_time);
  return { ...s, clock: { ...s.clock, mode: 'simulated' }, history: JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8')) as History };
};
const FIRST = past('06:55:00', '../public/mock/bhi-weekday-am-peak.history.json');
const LATER = past('07:04:45', '../test/weekday-070445.history.json');

/** The trains of the last 30 minutes, as the simulator lists them. */
const trainsOf = ({ sim_time, history }: Past) =>
  history.stops.filter((s) => toSeconds(s.actual ?? sim_time) >= toSeconds(sim_time) - 30 * 60).map((s) => s.train_id);

/** The trains in every strip that was drawn, from the first on. */
async function strips(page: Page): Promise<() => Promise<string[][]>> {
  await page.addInitScript(() => {
    const drawn: string[][] = [];
    Object.assign(window, { __strips: drawn });
    new MutationObserver(() => {
      if (!document.querySelector('.g-run')) return;
      const stood = Array.from(document.querySelectorAll<HTMLTableRowElement>('.strip-body tbody tr')).filter((r) => r.cells[3]!.textContent !== '—');
      drawn.push(stood.map((r) => r.cells[0]!.textContent));
    }).observe(document, { childList: true, subtree: true });
  });
  return () => page.evaluate(() => (window as unknown as { __strips: string[][] }).__strips);
}

/** The api as the page sees it: the stream, and the state with its history a little later. */
async function open(page: Page, first: Past, answer: (past: Past) => object = (p) => p): Promise<(next: Past) => void> {
  let now = first;
  let send!: (message: object) => void;
  await setLang(page, 'id');
  await page.addInitScript(() => localStorage.setItem('panel', 'open'));
  await page.routeWebSocket(/\/api\/v1\/stream$/, (ws) => {
    send = (m) => ws.send(JSON.stringify(m));
    send({ ...now, history: undefined });
  });
  await page.route('**/api/v1/state?history=true', async (route) => {
    await new Promise((done) => setTimeout(done, 300));
    await route.fulfill({ json: answer(now), headers: { 'access-control-allow-origin': '*' } });
  });
  await gotoViewer(page, { world: 0 });
  await waitScene(page);
  // A jump as the simulator sends it: a delta with the new clock and all that changed, and a snapshot with the same number.
  return (next) => {
    const { station_id, sim_time, emitted_at, clock, trains, platforms } = next;
    const seq = now.seq + 1;
    const trains_removed = now.trains.map((t) => t.id).filter((id) => !trains.some((t) => t.id === id));
    now = { ...next, seq };
    send({ type: 'delta', seq, station_id, sim_time, emitted_at, clock, trains, trains_removed, platforms });
    send({ ...now, history: undefined });
  };
}

const figure = (page: Page, label: string) => page.locator('.kpi', { hasText: label });
const LEFT = FIRST.history.stops.filter((s) => s.actual && toSeconds(s.actual) > toSeconds('05:55:00')).length;

test.use({ viewport: { width: 1280, height: 800 } });

test('live: full from the first strip on, and the figures of the last hour are there, also after a jump', async ({ page }) => {
  const drawn = await strips(page);
  const jump = await open(page, FIRST);
  await expect(figure(page, 'Berangkat/jam').locator('.kpi-value')).toHaveText(String(LEFT));
  await expect(figure(page, 'Berangkat/jam').locator('.kpi-note')).toHaveText(`jadwal ${LEFT}`);
  expect((await drawn()).filter((trains) => trains.join() !== trainsOf(FIRST).join())).toEqual([]);
  for (const next of [LATER, FIRST]) {
    jump(next);
    await expect(page.locator('.clock-sim')).toContainText(next.sim_time.replaceAll(':', '.'));
    await expect.poll(async () => (await drawn()).at(-1)).toEqual(trainsOf(next));
  }
});

for (const [name, param, files] of [['peak hour', 'replay', 'bhi-weekday-am-peak'], ['Sunday', 'carfree', 'bhi-sunday-car-free']] as const) {
  test(`the recording of the ${name}: full at its start`, async ({ page }) => {
    const history = JSON.parse(readFileSync(new URL(`../public/mock/${files}.history.json`, import.meta.url), 'utf8')) as History;
    const drawn = await strips(page);
    await gotoViewer(page, { world: 0, [param]: Math.floor(Date.now() / 1000) - 5 });
    await waitScene(page);
    const all = await drawn();
    expect(all.length).toBeGreaterThan(0);
    const before = trainsOf({ ...FIRST, history });
    // One may have left the window since 06:55:00.
    expect(all.filter((trains) => !trains.join().includes(before.slice(1).join()))).toEqual([]);
  });
}

test('before the opening the strip says that the station is closed', async ({ page }) => {
  const history: History = { ...FIRST.history, from: '03:20:00', stops: [], incidents: [] };
  const trains: Snapshot['trains'] = [{ id: 'TS-01', state: 'boarding', track: 2, load: 0.1, delay_s: 0, position_m: 150, scheduled_departure: '05:13:30' }];
  await open(page, { ...FIRST, sim_time: '05:10:00', recent_departures: [], trains, history });
  await expect(page.locator('.g-closed-lbl')).toHaveText('Stasiun tutup');
});

for (const [name, answer] of [['older than contract 0.5.0', (p: Past) => ({ ...p, history: undefined })], ['with no answer', () => ({ reason: 'internal_error', message: '' })]] as const) {
  test(`an api ${name}: what comes with the state is there, without an error`, async ({ page }) => {
    const errors: string[] = [];
    // CI has no station to load: the placeholder's own 404.
    page.on('console', (m) => m.type() === 'error' && !m.location().url.endsWith('/manifest.json') && errors.push(m.text()));
    await open(page, FIRST, answer);
    await expect(figure(page, 'Berangkat/jam').locator('.kpi-value')).toHaveText(String(LEFT));
    await expect(page.locator('.g-run').first()).toBeVisible();
    expect(errors).toEqual([]);
  });
}
