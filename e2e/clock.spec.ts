import type { Page } from '@playwright/test';
import type { Schemas, Snapshot } from '../src/contracts/types';
import { expect, gotoViewer, serveFixture, setLang, snapshotAt, test, waitScene } from './helpers';

// Decisions 111, 113: one clock (the stream's sim_time) that opens the popover, a chip only when it is not real time.

const BASE = snapshotAt('07:16:30');
const at = (clock: Partial<Schemas['Clock']>, over: Partial<Snapshot> = {}): Snapshot => ({ ...BASE, clock: { ...BASE.clock, ...clock }, ...over });
const SIMULATED = at({ mode: 'simulated', multiplier: 10 });
const REALTIME = at({ mode: 'realtime' });
const CLOSED = at({ mode: 'realtime' }, {
  sim_time: '01:30:00',
  trains: [],
  platforms: BASE.platforms.map(({ track }) => ({ track, waiting: 0, occupancy: 0, crowd_level: 'normal' as const })),
});

async function open(page: Page, state: Snapshot, sheet = 'peek'): Promise<void> {
  await page.addInitScript((s) => {
    localStorage.setItem('panel', 'open');
    localStorage.setItem('sheet', s);
  }, sheet);
  await serveFixture(page, [state]);
  await gotoViewer(page);
  await waitScene(page);
}

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });
    const phone = viewport.width < 600;

    for (const [name, state, chip] of [
      ['recording', BASE, 'Rekaman'],
      ['paused', at({ mode: 'simulated', paused: true }), 'Dijeda'],
      ['simulated', SIMULATED, 'Simulasi 10×'],
      ['simulated at 1×', at({ mode: 'simulated' }), 'Simulasi 1×'],
      ['real time', REALTIME, null],
    ] as const) {
      test(`${name}: one clock, ${chip ?? 'no chip'}`, async ({ page }) => {
        await open(page, state);
        await expect(page.locator('.clock-sim')).toHaveText('07.16.30 WIB');
        await expect(page.locator('.clock')).toHaveAttribute('aria-label', `Jam 07.16 WIB, ${chip ?? 'Waktu nyata'}`);
        await expect(page.locator('.mode-label:visible')).toHaveText(chip === null ? [] : [chip]);
        await expect(page.locator('.station-panel .panel-daytype')).toHaveText('Hari kerja');
      });
    }

    test('real time: the clock opens the popover with the day type and the note, no action', async ({ page }) => {
      await open(page, at({ mode: 'realtime', day_type: 'weekend_holiday' }));
      await expect(page.locator('.station-panel .panel-daytype')).toHaveText('Akhir pekan/libur');
      await page.locator('.clock').click();
      const dialog = page.getByRole('dialog', { name: 'Waktu nyata' });
      await expect(dialog).toContainText('Akhir pekan/libur');
      await expect(dialog).toContainText('Semua data disimulasikan');
      await expect(dialog.getByRole('button')).toHaveCount(0);
      const box = (await dialog.boundingBox())!;
      expect(box.x >= 0 && box.x + box.width <= viewport.width, 'popover on screen').toBe(true);
      await page.locator('.clock').click();
      await expect(dialog).toHaveCount(0);
    });

    test('a recording explains how to go live instead', async ({ page }) => {
      await open(page, BASE);
      await page.locator('.mode-chip:visible').click();
      const dialog = page.getByRole('dialog', { name: 'Rekaman' });
      await expect(dialog).toContainText('jalankan simulator dan api');
      await expect(dialog.getByRole('button')).toHaveCount(0);
    });

    test('closed station: "Stasiun tutup", clock shown, no alert', async ({ page }) => {
      await open(page, CLOSED, 'half');
      await expect(page.locator('.clock-sim')).toHaveText('01.30.00 WIB');
      await expect(page.getByRole('region', { name: 'Keberangkatan berikutnya' })).toContainText('Stasiun tutup');
      await expect(page.locator('.station-panel .status-badge').first()).toHaveText('Stasiun tutup');
      await expect(page.locator('.toast, .panel-stale, [role="alert"]')).toHaveCount(0);
      if (phone) await expect(page.getByText('Menunggu di peron')).toHaveCount(1);
    });

    test('strip labels neither overlap nor leave the plot (G1, G4)', async ({ page }) => {
      // ESC-P2 goes out at 07:05, while TS-12 stands at track 1.
      for (const time of ['07:06:00', '07:11:30', '07:20:00']) {
        await page.unroute('**/mock/bhi-weekday-am-peak.ndjson');
        await open(page, snapshotAt(time));
        const clashes = await page.locator('.strip-plot').evaluate((plot) => {
          const edge = plot.getBoundingClientRect();
          const boxes = Array.from(plot.querySelectorAll('text'), (el) => ({ text: el.textContent, r: el.getBoundingClientRect() }));
          const found = boxes.filter(({ r }) => r.left < edge.left - 0.5 || r.right > edge.right + 0.5).map(({ text }) => `${text} is cut`);
          boxes.forEach((a, i) => {
            for (const b of boxes.slice(i + 1)) {
              if (a.r.left < b.r.right && b.r.left < a.r.right && a.r.top + 2 < b.r.bottom && b.r.top + 2 < a.r.bottom) found.push(`${a.text} over ${b.text}`);
            }
          });
          return found;
        });
        expect(clashes, time).toEqual([]);
        if (!phone && time !== '07:20:00') await expect(page.locator('.g-inc-lbl')).toHaveText('Eskalator 2, peron');
      }
    });
  });
}

test('EN: the clock and the chip in English', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await setLang(page, 'en');
  await open(page, SIMULATED);
  await expect(page.locator('.clock-sim')).toHaveText('07:16:30 WIB');
  await expect(page.locator('.mode-label:visible')).toHaveText('Simulation 10×');
});
