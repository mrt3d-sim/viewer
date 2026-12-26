import type { Locator, Page } from '@playwright/test';
import { expect, facilityOutage, gotoViewer, serveFixture, setLang, snapshotAt, test, waitLandedOn, waitScene, withOutages } from './helpers';

type Box = { x: number; y: number; width: number; height: number };
const apart = (a: Box, b: Box) => a.x >= b.x + b.width || b.x >= a.x + a.width || a.y >= b.y + b.height || b.y >= a.y + a.height;

// One call for all of them: GitHub has no graphics card, and there each call waits for a slow frame of the streets.
const boxes = (l: Locator): Promise<Box[]> =>
  l.evaluateAll((els) =>
    els
      .filter((el) => el.checkVisibility({ visibilityProperty: true }))
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0)
      .map(({ x, y, width, height }) => ({ x, y, width, height })),
  );

async function openWithOutages(page: Page, panel: 'open' | 'collapsed', query = {}): Promise<void> {
  await page.addInitScript((p) => localStorage.setItem('panel', p), panel);
  await serveFixture(page, [
    withOutages(snapshotAt('07:16:30'), [
      facilityOutage('LFT-1', 'critical', 1),
      facilityOutage('ESC-P2', 'warning', 2),
      facilityOutage('GATE-1', 'critical', 3),
    ]),
  ]);
  await gotoViewer(page, query);
  await waitScene(page);
  await expect(page.locator('.toast')).toHaveCount(3);
}

// DESIGN "Alerts center": toasts never cover the panel, the camera toolbar, the strip or the disclaimer, at any width.
for (const [width, height] of [
  [1280, 800],
  [900, 800],
  [390, 844],
] as const) {
  for (const panel of ['open', 'collapsed'] as const) {
    test(`${width}x${height}, panel ${panel}: toasts stay clear of panel, toolbar, strip and disclaimer`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openWithOutages(page, panel);
      if (width < 1200 && panel === 'open' && width >= 600) await page.locator('.panel-tab').click();
      // The stack clips toasts that do not fit: only the part inside it is drawn.
      const stack = (await page.locator('.toast-stack').boundingBox())!;
      const toasts = (await boxes(page.locator('.toast')))
        .map((t) => {
          const y = Math.max(t.y, stack.y);
          return { ...t, y, height: Math.min(t.y + t.height, stack.y + stack.height) - y };
        })
        .filter((t) => t.height > 0);
      expect(toasts.length).toBeGreaterThan(0);
      const others = await boxes(page.locator('.station-panel, .camera-toolbar, .floor-switch, .occupancy-strip, .disclaimer-bar, .header'));
      for (const t of toasts) {
        expect(t.x >= 0 && t.x + t.width <= width, 'toast on screen').toBe(true);
        for (const o of others) expect(apart(t, o), `toast ${JSON.stringify(t)} clear of ${JSON.stringify(o)}`).toBe(true);
      }
    });
  }
}

test('390x664, a phone with the bars of its browser: the newest toast is whole beside the map credit', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await setLang(page, 'en');
  await openWithOutages(page, 'collapsed', { world: 1 });
  await expect(page.locator('.world-credit')).toBeVisible();
  const stack = (await page.locator('.toast-stack').boundingBox())!;
  const newest = (await page.locator('.toast').last().boundingBox())!;
  expect(newest.y).toBeGreaterThanOrEqual(stack.y);
  expect(newest.y + newest.height).toBeLessThanOrEqual(stack.y + stack.height);
});

test('alerts center: Aktif / Semua from the bell, "Lihat di 3D" flies there; a closed toast stays in the bell', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openWithOutages(page, 'collapsed');
  const esc = page.locator('.toast').filter({ hasText: 'Eskalator 2, peron' });
  await esc.getByRole('button', { name: 'Tutup, simpan di pusat peringatan' }).click();
  await expect(page.locator('.toast')).toHaveCount(2);
  await page.getByRole('button', { name: 'Pusat peringatan, 3 aktif' }).click();
  const center = page.getByRole('dialog', { name: 'Pusat peringatan' });
  await expect(center.getByRole('tab', { name: /^Aktif/ })).toHaveAttribute('aria-selected', 'true');
  await expect(center.locator('.alerts-rows li')).toHaveCount(3);
  await expect(center).toContainText('Kritis · 07.16.00');
  await center.getByRole('tab', { name: /^Semua/ }).click();
  await expect(center.locator('.alerts-rows li')).toHaveCount(3);
  await center.getByRole('button', { name: 'Lihat di 3D: Eskalator 2, peron tidak beroperasi' }).click();
  await expect(center).toHaveCount(0);
  await waitLandedOn(page, 'incident', 'ESC-P2');
});
