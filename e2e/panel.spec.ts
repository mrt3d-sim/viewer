import {
  address,
  distance,
  expect,
  facilityOutage,
  flyToOverview,
  MOBILE_VIEWPORT,
  openViewer,
  popup,
  project,
  serveFixture,
  snapshotAt,
  test,
  waitLanded,
  waitLandedOn,
  waitScene,
  withOutages,
} from './helpers';

const panel = '.station-panel';

test.describe('station panel at 1280x800', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('open by default, keeps ≥ 70 % of the width for the 3D, remembers collapsing', async ({ page }) => {
    await serveFixture(page, [snapshotAt('07:16:30')]);
    await page.goto(address());
    await waitScene(page);
    await expect(page.locator(panel)).toHaveAttribute('data-expanded', 'true');
    const box = (await page.locator(panel).boundingBox())!;
    expect(1280 - box.x, 'panel and its margin').toBeLessThanOrEqual(1280 * 0.3);
    const strip = (await page.locator('.occupancy-strip').boundingBox())!;
    expect(box.x - strip.x - strip.width, 'the strip keeps the 12 px gap though the panel slid in').toBeCloseTo(12, 0);
    for (const name of [/^Stasiun/, /^Kereta/, /^Fasilitas/, /^Insiden/]) await expect(page.getByRole('tab', { name })).toBeVisible();
    // DESIGN glossary labels; the on-time assumption is labelled in the figure's note.
    await expect(page.locator('.kpi-label')).toHaveText(['Orang di peron', 'Berangkat/jam', 'Tepat waktu']);
    await expect(page.locator('.kpi-note').nth(2)).toContainText('asumsi');

    // By keyboard: focus follows the toggle from one state to the other.
    await page.getByRole('button', { name: 'Ciutkan panel stasiun' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator(panel)).toHaveAttribute('data-expanded', 'false');
    await expect(page.locator('.panel-tab')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Ciutkan panel stasiun' })).toBeFocused();
    await page.getByRole('button', { name: 'Ciutkan panel stasiun' }).click();
    await expect(page.locator(panel)).toHaveAttribute('data-expanded', 'false');
    await page.reload();
    await waitScene(page);
    await expect(page.locator(panel)).toHaveAttribute('data-expanded', 'false');
    await page.keyboard.press(']');
    await expect(page.locator(panel)).toHaveAttribute('data-expanded', 'true');
    expect(await page.evaluate(() => localStorage.getItem('panel'))).toBe('open');
  });

  test('a facility row flies to its view and opens its popover; trains are listed', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('panel', 'open'));
    await serveFixture(page, [withOutages(snapshotAt('07:16:30'), [facilityOutage('ESC-P2', 'critical', 1)])]);
    await openViewer(page);
    await waitLanded(page, 'overview');
    await expect(page.locator(`${panel} .status-badge`).first()).toHaveText('1 gangguan');
    await page.getByRole('tab', { name: /^Fasilitas/ }).click();
    await expect(page.getByRole('tab', { name: /^Fasilitas/ })).toContainText('19/20');
    await page.locator('.panel-row[data-target="facility:ESC-P2"]').click();
    await waitLandedOn(page, 'incident', 'ESC-P2');
    await expect(popup(page, 'facility:ESC-P2')).toHaveCount(1);
    await expect(page.locator('.panel-row[data-target="facility:ESC-P2"]')).toHaveAttribute('aria-pressed', 'true');

    await page.getByRole('tab', { name: /^Kereta/ }).click();
    const rows = page.locator('.train-row');
    expect(await rows.count()).toBeGreaterThan(0);
    await page.getByRole('tab', { name: /^Insiden/ }).click();
    // The outage helper raises alerts without incidents, so the tab shows its empty state.
    await expect(page.locator('.panel-body')).toContainText('Tidak ada insiden aktif');
  });
});

test.describe('station panel at 1000x800', () => {
  test.use({ viewport: { width: 1000, height: 800 } });

  test('starts collapsed below 1200 px even when stored open', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('panel', 'open'));
    await serveFixture(page, [snapshotAt('07:16:30')]);
    await openViewer(page);
    await expect(page.locator(panel)).toHaveAttribute('data-expanded', 'false');
  });
});

test.describe('camera keys and toolbar', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('Q rotates, + zooms, 0 resets, ? lists the shortcuts, V opens the views menu', async ({ page }) => {
    await serveFixture(page, [snapshotAt('07:16:30')]);
    await openViewer(page);
    await waitLanded(page, 'overview');
    const gate = () => project(page, { kind: 'facility', id: 'GATE-1' });
    const before = await gate();
    await page.keyboard.press('q');
    await expect.poll(async () => distance(await gate(), before), { message: 'Q turns the view' }).toBeGreaterThan(15);
    await page.keyboard.press('+');
    await page.keyboard.press('0');
    await waitLanded(page, 'overview');
    await page.keyboard.press('?');
    await expect(page.getByRole('dialog', { name: 'Bantuan' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Bantuan' })).toHaveCount(0);
    await page.keyboard.press('v');
    await expect(page.getByRole('menu', { name: 'Tampilan' })).toBeVisible();
    await expect(page.getByRole('menuitemradio', { name: 'Ikhtisar', exact: true })).toHaveAttribute('aria-checked', 'true');
    // A view key flies there and closes the menu.
    await page.keyboard.press('2');
    await expect(page.getByRole('menu', { name: 'Tampilan' })).toHaveCount(0);
    await waitLanded(page, 'concourse');
    // I with no incident says so instead of doing nothing.
    await page.keyboard.press('i');
    await expect(page.locator('.cam-note')).toContainText('Tidak ada insiden aktif');
    await page.keyboard.press('1');
    await waitLanded(page, 'overview');
    await page.getByRole('button', { name: 'Orbit sinematik' }).click();
    await expect(page.getByRole('button', { name: 'Orbit sinematik' })).toHaveAttribute('aria-pressed', 'true');
    const orbiting = await gate();
    await expect.poll(async () => distance(await gate(), orbiting), { message: 'the orbit turns the view' }).toBeGreaterThan(5);
    await page.keyboard.press('o');
    await expect(page.getByRole('button', { name: 'Orbit sinematik' })).toHaveAttribute('aria-pressed', 'false');
  });

  for (const viewport of [{ width: 1280, height: 800 }, MOBILE_VIEWPORT]) {
    test(`${viewport.width}x${viewport.height}: single-key shortcuts switch off, stay off after a reload and come back by keyboard`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await serveFixture(page, [snapshotAt('07:16:30')]);
      await openViewer(page);
      await waitLanded(page, 'overview');
      const sheet = page.getByRole('dialog', { name: 'Bantuan' });
      const toggle = page.getByRole('switch', { name: 'Pintasan satu tombol' });
      const tool = page.getByRole('button', { name: 'Bantuan' });
      await tool.click();
      const box = (await sheet.boundingBox())!;
      expect(box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width && box.y + box.height <= viewport.height, 'sheet on screen').toBe(true);
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-checked', 'false');
      await page.keyboard.press('Escape');
      await expect(sheet).toHaveCount(0);

      await page.reload();
      await waitScene(page);
      await flyToOverview(page);
      await waitLanded(page, 'overview');
      const gate = () => project(page, { kind: 'facility', id: 'GATE-1' });
      const before = await gate();
      for (const key of ['?', 'v', 'q', '+', '-', '3', ']', 'o', 'i', 'w']) await page.keyboard.press(key);
      await page.waitForTimeout(500);
      expect(distance(await gate(), before), 'the camera has not moved').toBeLessThanOrEqual(1);
      await expect(page.locator('[role="dialog"]:visible, .views-menu')).toHaveCount(0);
      await page.keyboard.press('ArrowLeft');
      await expect.poll(async () => distance(await gate(), before), { message: 'arrows still pan' }).toBeGreaterThan(5);

      await tool.focus();
      await page.keyboard.press('Enter');
      // Close, the tour, the report link, the switch.
      for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
      await expect(toggle).toBeFocused();
      await page.keyboard.press('Space');
      await expect(toggle).toHaveAttribute('aria-checked', 'true');
      await page.keyboard.press('?');
      await expect(sheet).toHaveCount(0);
    });
  }

  test('capture mode: only the disclaimer over the scene, one orbit after the fly-in', async ({ page }) => {
    test.setTimeout(120_000);
    await serveFixture(page, [snapshotAt('07:16:30')]);
    await openViewer(page, { capture: 1 });
    await expect(page.locator('.header, .camera-toolbar, .floor-switch, .station-panel, .toast-stack')).toHaveCount(0);
    await expect(page.locator('.disclaimer-bar')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-capture', 'orbit', { timeout: 30_000 });
    await expect(page.locator('html')).toHaveAttribute('data-capture', 'done', { timeout: 40_000 });
    expect(await page.evaluate(() => (document.querySelector('.scene-slot canvas') as HTMLCanvasElement).width / innerWidth)).toBe(2);
  });
});
