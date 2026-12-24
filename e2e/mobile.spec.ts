import { expect, expectOneLineDisclaimer, gotoViewer, serveFixture, setLang, snapshotAt, test, waitScene } from './helpers';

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

  test('the menus of the toolbar open over the half-open sheet', async ({ page }) => {
    await serveFixture(page, [snapshotAt('07:16:30')]);
    await gotoViewer(page);
    await waitScene(page);
    await page.locator('.sheet-handle').click();
    await expect(page.locator('.bottom-sheet')).toHaveAttribute('data-snap', 'half');
    for (const [key, menu] of [['v', '.views-menu'], ['?', '.shortcut-sheet']] as const) {
      await page.keyboard.press(key);
      const box = page.locator(menu);
      await expect(box).toBeVisible();
      const onTop = await box.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const sheet = document.querySelector('.bottom-sheet')!.getBoundingClientRect();
        return { overlaps: r.bottom > sheet.top + 20, hit: el.contains(document.elementFromPoint(r.left + r.width / 2, r.bottom - 8)) };
      });
      expect(onTop, menu).toEqual({ overlaps: true, hit: true });
      await page.keyboard.press('Escape');
    }
  });
});

test.describe('844x390: a phone held sideways', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  test('the toolbar and its menus stay between the header and the disclaimer', async ({ page }) => {
    await serveFixture(page, [snapshotAt('07:16:30')]);
    await gotoViewer(page);
    await waitScene(page);
    const top = (await page.locator('header').first().boundingBox())!.height;
    const bottom = (await page.locator('.disclaimer-bar').boundingBox())!.y;
    const expectBetween = async (selector: string) => {
      const box = (await page.locator(selector).boundingBox())!;
      expect(box.y, `top of ${selector}`).toBeGreaterThanOrEqual(top);
      expect(box.y + box.height, `bottom of ${selector}`).toBeLessThanOrEqual(bottom);
    };
    await expectBetween('.camera-toolbar');
    await page.locator('.cam-views').tap();
    await expectBetween('.views-menu');
    await page.locator('.camera-toolbar [aria-haspopup="dialog"]').tap();
    await expectBetween('.shortcut-sheet');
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

for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
  for (const [lang, text] of [
    ['id', 'Adegan pengganti: model stasiun tidak ditemukan'],
    ['en', 'Placeholder scene: station models not found'],
  ] as const) {
    test(`${viewport.width}x${viewport.height} ${lang}: the placeholder scene says so, clear of the controls`, async ({ page }, testInfo) => {
      await page.setViewportSize(viewport);
      await setLang(page, lang);
      await page.route('**/assets/manifest.json', (r) => r.fulfill({ status: 404 }));
      await serveFixture(page, [snapshotAt('07:16:30')]);
      await gotoViewer(page);
      await waitScene(page);
      const chip = page.locator('.placeholder-chip');
      await expect(chip).toHaveText(text);
      await onScreen(page, '.placeholder-chip');
      const a = (await chip.boundingBox())!;
      // One call for all of them: GitHub has no graphics card, and there each call waits for a slow frame of the streets.
      const others = await page
        .locator('.header, .camera-toolbar, .floor-switch, .occupancy-strip, .station-panel, .panel-tab, .disclaimer-bar')
        .evaluateAll((els) =>
          els.map((el) => {
            const { x, y, width, height } = el.getBoundingClientRect();
            return { name: el.className, x, y, width, height };
          }),
        );
      for (const b of others.filter((o) => o.width > 0 && o.height > 0)) {
        const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
        expect(apart, `chip ${JSON.stringify(a)} clear of ${JSON.stringify(b)}`).toBe(true);
      }
      await page.screenshot({ path: testInfo.outputPath('placeholder.png') });
    });
  }
}
