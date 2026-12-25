import type { Page } from '@playwright/test';
import { cameraEye, catalog, expect, MOBILE_VIEWPORT, openViewer, pressPreset, serveFixture, setLang, snapshotAt, test, waitLanded } from './helpers';

/** What the form of `web` is given. */
async function reported(form: Page): Promise<Record<string, string>> {
  await form.waitForLoadState();
  const { origin, pathname, searchParams } = new URL(form.url());
  return { page: origin + pathname, ...Object.fromEntries(searchParams) };
}
const rounded = (eye: number[]) => eye.map((v) => Number(v.toFixed(2)));
const eyeOf = (view: Record<string, string>) => view['camera']!.split(',').slice(0, 3).map(Number);

for (const [viewport, lang, form] of [
  [{ width: 1280, height: 800 }, 'id', '/masukan/'],
  [MOBILE_VIEWPORT, 'en', '/en/feedback/'],
] as const) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test(`Report this view (${lang}): a new tab with the camera, floor and time of that moment, by mouse, middle click and keyboard`, async ({ page, context }, testInfo) => {
      const text = catalog(lang);
      await context.route('http://localhost:4321/**', (route) => route.fulfill({ contentType: 'text/html', body: '<title>web</title>' }));
      await setLang(page, lang);
      await serveFixture(page, [snapshotAt('07:06:00')]);
      await openViewer(page);
      await pressPreset(page, 'platform');
      await waitLanded(page, 'platform');
      await page.getByRole('button', { name: text['help.title'] }).click();
      const link = page.getByRole('dialog', { name: text['help.title'] }).getByRole('link', { name: text['help.report'] });
      await expect(link).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: testInfo.outputPath('help.png') });

      const click = async (how: () => Promise<void>) => {
        const [tab] = await Promise.all([context.waitForEvent('page'), how()]);
        const view = await reported(tab);
        await tab.close();
        return view;
      };
      const first = await click(() => link.click());
      expect(first).toMatchObject({ page: `http://localhost:4321${form}`, theme: 'system', lang, kind: 'looks_wrong', app: 'viewer', floor: 'platform', version: 'dev' });
      expect(first['camera']).toMatch(/^-?[0-9]{1,4}(\.[0-9]{1,2})?(,-?[0-9]{1,4}(\.[0-9]{1,2})?){5}$/);
      expect(eyeOf(first)).toEqual(rounded(await cameraEye(page)));
      const time = new Date(Number(first['sim_time']) * 1000).toLocaleTimeString('en-GB', { timeZone: 'Asia/Jakarta' });
      expect(time, 'the clock of the HUD').toBe('07:06:00');

      // The camera moves on while the sheet is open.
      for (const [key, how] of [['q', () => link.click({ button: 'middle' })], ['e', () => link.press('Enter')]] as const) {
        const before = await cameraEye(page);
        await page.keyboard.press(key);
        await expect.poll(() => cameraEye(page)).not.toEqual(before);
        await page.waitForTimeout(500);
        const view = await click(how);
        // Not by rounding: q and then e lead back to a place on the edge between two hundredths.
        for (const [i, metres] of (await cameraEye(page)).entries()) expect(eyeOf(view)[i]).toBeCloseTo(metres, 1);
        expect(eyeOf(view)).not.toEqual(rounded(before));
      }

      // The context menu by keyboard, for "Copy link".
      const old = await link.getAttribute('href');
      await page.keyboard.press('q');
      await page.waitForTimeout(500);
      await link.dispatchEvent('contextmenu');
      expect(await link.getAttribute('href')).not.toBe(old);
    });
  });
}
