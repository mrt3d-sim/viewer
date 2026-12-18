import { expect, expectOneLineDisclaimer, gotoViewer, serveFixture, snapshotAt, test, waitScene } from './helpers';

async function onScreen(page: import('@playwright/test').Page, selector: string): Promise<void> {
  const b = (await page.locator(selector).first().boundingBox())!;
  const v = page.viewportSize()!;
  expect(b.y >= 0 && b.y + b.height <= v.height && b.x >= 0 && b.x + b.width <= v.width, `${selector} fully on screen`).toBe(true);
}

test.describe('390x844: bottom sheet and compact strip (DESIGN "Mobile bottom sheet")', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('peek shows station, mode chip, KPIs and the compact strip; the handle steps half → full → peek', async ({ page }) => {
    await serveFixture(page, [snapshotAt('07:16:30')]);
    await gotoViewer(page);
    await waitScene(page);
    const sheet = page.locator('.bottom-sheet');
    await expect(sheet).toHaveAttribute('data-snap', 'peek');
    // F4: recording / live state visible without opening a menu.
    await expect(sheet.locator('.mode-chip')).toBeVisible();
    await expect(sheet.locator('.sheet-kpis .kpi')).toHaveCount(3);
    await expect(sheet.locator('.occupancy-strip[data-compact="true"] svg')).toBeVisible();
    await expect(page.locator('.occupancy-strip[data-compact="false"]')).toHaveCount(0);
    await expectOneLineDisclaimer(page.locator('.disclaimer-bar'), 'id');
    await onScreen(page, '.disclaimer-bar');

    const handle = sheet.locator('.sheet-handle');
    await handle.click();
    await expect(sheet).toHaveAttribute('data-snap', 'half');
    await expect(sheet.getByRole('tab', { name: /^Stasiun/ })).toBeVisible();
    for (const tab of await sheet.getByRole('tab').all()) expect((await tab.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await onScreen(page, '.disclaimer-bar');
    await handle.click();
    await expect(sheet).toHaveAttribute('data-snap', 'full');
    await expect(page.locator('.camera-toolbar')).toBeHidden();
    await onScreen(page, '.disclaimer-bar');
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveAttribute('data-snap', 'half');
    await handle.click();
    await handle.click();
    await expect(sheet).toHaveAttribute('data-snap', 'peek');
    await expect(page.locator('.camera-toolbar')).toBeVisible();
    await page.reload();
    await waitScene(page);
    await expect(page.locator('.bottom-sheet')).toHaveAttribute('data-snap', 'peek');
  });
});

test.describe('1280x800: track-occupancy strip', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('rows, legend, now line; ≤ 13 % of the height; collapses and remembers it', async ({ page }) => {
    await serveFixture(page, [snapshotAt('07:16:30')]);
    await gotoViewer(page);
    await waitScene(page);
    const strip = page.locator('.occupancy-strip');
    await expect(strip.locator('.strip-track')).toHaveText(['Jalur 1', 'Jalur 2']);
    await expect(strip.locator('.g-now')).toHaveCount(1);
    await expect(strip.locator('.g-run').first()).toBeVisible();
    await expect(strip.getByRole('img', { name: /^Okupansi jalur/ })).toBeVisible();
    expect((await strip.boundingBox())!.height).toBeLessThanOrEqual(800 * 0.13 + 1);
    await onScreen(page, '.disclaimer-bar');
    await strip.getByRole('button', { name: 'Ciutkan grafik okupansi' }).click();
    await expect(strip.locator('.strip-body')).toHaveCount(0);
    await page.reload();
    await waitScene(page);
    await expect(page.locator('.occupancy-strip').getByRole('button', { name: 'Buka grafik okupansi' })).toHaveAttribute('aria-expanded', 'false');
  });
});
