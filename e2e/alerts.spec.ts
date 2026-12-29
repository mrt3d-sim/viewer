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

/** A toast without room is in a second column of the stack, which is not drawn; the newest comes first. Each of the others is whole. */
async function inSight(page: Page): Promise<Box[]> {
  await page.locator('.toast').evaluateAll((toasts) => Promise.allSettled(toasts.flatMap((t) => t.getAnimations()).map((a) => a.finished)));
  const stack = (await page.locator('.toast-stack').boundingBox())!;
  const toasts = (await boxes(page.locator('.toast'))).filter((t) => t.x < stack.x + stack.width && t.x + t.width > stack.x);
  for (const t of toasts) expect(t.y >= stack.y && t.y + t.height <= stack.y + stack.height + 0.5, `toast ${JSON.stringify(t)} whole in ${JSON.stringify(stack)}`).toBe(true);
  return toasts;
}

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
      const toasts = await inSight(page);
      expect(toasts.length).toBeGreaterThan(0);
      const others = await boxes(page.locator('.station-panel, .camera-toolbar, .floor-switch, .occupancy-strip, .disclaimer-bar, .header'));
      for (const t of toasts) {
        expect(t.x >= 0 && t.x + t.width <= width, 'toast on screen').toBe(true);
        for (const o of others) expect(apart(t, o), `toast ${JSON.stringify(t)} clear of ${JSON.stringify(o)}`).toBe(true);
      }
    });
  }
}

for (const lang of ['id', 'en'] as const) {
  test(`a phone with the bars of its browser, ${lang}: the newest of three toasts is whole beside the map credit, and none is cut`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 664 });
    await setLang(page, lang);
    await openWithOutages(page, 'collapsed', { world: 1 });
    await expect(page.locator('.world-credit')).toBeVisible();
    for (const [width, height] of [[390, 664], [375, 667], [375, 553], [360, 640]] as const) {
      await page.setViewportSize({ width, height });
      await expect(async () => {
        // First until they stand: they slide in, and without a graphics card that takes some seconds.
        const seen = await inSight(page);
        const [newest] = await boxes(page.locator('.toast').first());
        expect(seen, `${width}x${height}`).toContainEqual(newest);
      }).toPass({ timeout: 30_000 });
    }
    // The keyboard brings one that waits into its place.
    const second = page.locator('.toast').nth(1);
    await second.getByRole('button').first().focus();
    await expect(async () => expect(await inSight(page)).toEqual(await boxes(second))).toPass({ timeout: 30_000 });
  });
}

test('in larger text a toast higher than its room scrolls to its buttons', async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: 'mrt3d_prefs', value: 'text=larger', url: baseURL! }]);
  await page.setViewportSize({ width: 390, height: 664 });
  await openWithOutages(page, 'collapsed');
  const newest = page.locator('.toast').first();
  await expect(newest.locator('.btn-small')).not.toBeInViewport({ ratio: 1 });
  await newest.locator('.toast-text').hover();
  await page.mouse.wheel(0, 200);
  await expect(newest.locator('.btn-small')).toBeInViewport({ ratio: 1 });
});

test('beside the open panel of a narrow window the words of a toast stay whole', async ({ page }) => {
  await page.setViewportSize({ width: 860, height: 400 });
  await openWithOutages(page, 'collapsed');
  await page.locator('.panel-tab').click();
  for (const width of [860, 844, 800, 780, 770]) {
    await page.setViewportSize({ width, height: 400 });
    const broken = () =>
      page.locator('.toast-text').evaluateAll((texts) =>
        texts.flatMap(({ firstChild }) =>
          [...firstChild!.textContent!.matchAll(/\S+/g)]
            .filter(({ 0: word, index }) => {
              const range = document.createRange();
              range.setStart(firstChild!, index);
              range.setEnd(firstChild!, index + word.length);
              return range.getClientRects().length > 1;
            })
            .map(([word]) => word),
        ),
      );
    await expect.poll(broken, `${width} px`).toEqual([]);
    expect((await inSight(page)).length, `${width} px`).toBeGreaterThan(0);
  }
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
