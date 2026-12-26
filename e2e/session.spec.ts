import AxeBuilder from '@axe-core/playwright';
import type { Page, WebSocketRoute } from '@playwright/test';
import type { Schemas } from '../src/contracts/types';
import { expect, gotoViewer, installDrawSwitch, nextFrames, setLang, snapshotAt, test, waitScene } from './helpers';

// Live build against e2e/fake-auth.ts (VIEW-18, decision 251): no sign-in on the page; the live control is there only
// when the session shared with the other apps holds `sim.control`.

const BASE = snapshotAt('07:16:30');
const at = (clock: Partial<Schemas['Clock']>) => JSON.stringify({ ...BASE, clock: { ...BASE.clock, ...clock } });
const SIMULATED = at({ mode: 'simulated', multiplier: 10 });
const REALTIME = at({ mode: 'realtime' });
const ORIGIN = `http://localhost:${process.env['PW_LIVE_PORT'] ?? 4174}`;
const RETURN = 'Kembali ke waktu nyata';
/** The choices that everybody has, for this tab only. */
const WORLDS = { id: ['Lihat jam sibuk', 'Car Free Day, Minggu pagi'], en: ['See the peak hour', 'Car-free day, Sunday morning'] };

type Login = 'operator' | 'viewer';
/** Every word and address of a sign-in, in both languages. */
const SIGN_IN = /sign.?(in|out|up)\b|account|\bmasuk\b(?! [A-F]\b)|keluar|akun|\badmin\b/i;

/** A sign-in in another app: cookies as auth sets them (e2e/fake-auth.ts); `expired`: the access token has run out, `gone`: the refresh has too. */
async function signIn(page: Page, login: Login, state: 'valid' | 'expired' | 'gone' = 'valid'): Promise<void> {
  const cookie = { domain: 'localhost', httpOnly: true, sameSite: 'Lax' } as const;
  await page.context().clearCookies();
  await page.context().addCookies([
    ...(state === 'valid' ? [{ ...cookie, name: 'mrt3d_access', value: login, path: '/' }] : []),
    { ...cookie, name: 'mrt3d_refresh', value: state === 'gone' ? 'gone' : login, path: '/v1/session' },
  ]);
}

/** Opens the viewer on a stream that stands still; `sent` holds every request to auth and the api but the one for the past (history.spec.ts), `errors` the errors in the console. */
async function open(page: Page, { lang = 'id', query = {} }: { lang?: 'id' | 'en'; query?: Record<string, string | number> } = {}) {
  const seen = { sent: [] as string[], sockets: [] as WebSocketRoute[], errors: [] as string[] };
  // Without the assets repo (CI) the manifest is a 404: the placeholder scene, not a matter of the session.
  page.on('console', (m) => m.type() === 'error' && !m.location().url.endsWith('/assets/manifest.json') && seen.errors.push(m.text()));
  page.on('request', (r) => {
    const { pathname } = new URL(r.url());
    if (pathname === '/api/v1/state') return;
    if (pathname.startsWith('/v1/') || pathname.startsWith('/api/')) seen.sent.push(`${r.method()} ${pathname}`);
  });
  await installDrawSwitch(page, false);
  await setLang(page, lang);
  await page.routeWebSocket(/\/api\/v1\/stream$/, (ws) => {
    seen.sockets.push(ws);
    ws.send(SIMULATED);
  });
  await gotoViewer(page, query);
  await waitScene(page);
  return seen;
}

async function popover(page: Page) {
  await page.locator('.mode-chip:visible').first().click();
  const dialog = page.locator('.mode-explainer');
  await expect(dialog).toBeVisible();
  await dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  return dialog;
}

async function clean(page: Page, scope: string): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).include(scope).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  // Known exceptions: the clock's name has no seconds (src/hud/Clock.tsx); axe reads the station code and name as one word.
  const known = /class="header-control (clock|station-chip)"/;
  expect(violations.filter((v) => !(v.id === 'label-content-name-mismatch' && v.nodes.every((n) => known.test(n.html))))).toEqual([]);
}

/** Links and buttons of `scope`, hidden ones too, by name and address. */
const controls = (page: Page, scope: string) =>
  page.locator(`${scope} :is(a, button, input, form)`).evaluateAll((els) => els.map((el) => `${el.getAttribute('aria-label') ?? el.textContent} ${el.getAttribute('href') ?? el.getAttribute('action') ?? ''}`));

const focusTab = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('focus')));

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    for (const login of [null, 'viewer'] as const) {
      test(`${login ?? 'a visitor'}: no sign-in, no account and no live control, without a word about it or an error`, async ({ page }) => {
        if (login) await signIn(page, login);
        const seen = await open(page);
        expect((await controls(page, 'body')).filter((c) => SIGN_IN.test(c))).toEqual([]);
        expect(seen.sent, 'auth is asked only when the popover opens').toEqual([]);
        const asked = page.waitForResponse('**/v1/session');
        const dialog = await popover(page);
        await asked;
        await nextFrames(page, 2);
        await expect(dialog.locator('a, button')).toHaveText(WORLDS.id);
        await expect(dialog.getByRole('status')).toBeEmpty();
        expect(await dialog.innerText()).not.toMatch(SIGN_IN);
        expect(seen.sent).toEqual(['GET /v1/session']);
        expect(seen.errors).toEqual([]);
      });
    }

    test('a session from elsewhere with sim.control returns to real time; the header stays the same', async ({ page }) => {
      const seen = await open(page);
      const header = await controls(page, '.header');
      await signIn(page, 'operator');
      await focusTab(page);
      const dialog = await popover(page);
      const action = dialog.getByRole('button', { name: RETURN });
      await expect(action).toBeVisible();
      // Seen without scrolling, not cut by the sheet or the disclaimer.
      expect(await action.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return [r.top + 2, r.bottom - 2].every((y) => el.contains(document.elementFromPoint(r.x + r.width / 2, y)));
      }), 'action visible').toBe(true);
      const box = (await dialog.boundingBox())!;
      expect(box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width && box.y + box.height <= viewport.height, 'popover on screen').toBe(true);
      if (viewport.width < 600) expect((await action.boundingBox())!.height, 'touch target').toBeGreaterThanOrEqual(44);
      await action.click();
      await expect(dialog.getByRole('status')).toHaveText('Kembali ke waktu nyata diterima');
      expect(seen.sent.filter((r) => r.includes('control'))).toEqual(['POST /api/v1/control/realtime']);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      expect(await controls(page, '.header')).toEqual(header);
    });

    test('keyboard only: back to real time ends on the clock, with the result still readable', async ({ page }) => {
      await signIn(page, 'operator');
      const { sockets } = await open(page);
      const chip = page.locator('.mode-chip:visible');
      for (let i = 0; i < 20 && !(await chip.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
      await expect(chip).toBeFocused();
      await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeFocused();
      const action = dialog.getByRole('button', { name: RETURN });
      // First what changes this tab only, then what changes the station for everybody.
      const toAction = async () => {
        await expect(action).toBeVisible();
        for (const name of WORLDS.id) {
          await page.keyboard.press('Tab');
          await expect(dialog.getByRole('button', { name })).toBeFocused();
        }
        await page.keyboard.press('Tab');
        await expect(action).toBeFocused();
      };
      await toAction();
      await page.keyboard.press('Enter');
      await expect(dialog.getByRole('status')).toHaveText('Kembali ke waktu nyata diterima');
      await page.keyboard.press('Escape');
      await expect(chip).toBeFocused();
      await page.keyboard.press('Enter');
      await toAction();
      sockets.at(-1)!.send(REALTIME);
      await expect(action).toHaveCount(0);
      await expect(page.locator('.clock')).toBeFocused();
      await expect(dialog).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(chip).toHaveText('Waktu nyata');
      await expect(chip).toBeFocused();
    });

    test('axe on the popover and the header, in both themes', async ({ page }) => {
      for (const login of [null, 'operator'] as const) {
        if (login) await signIn(page, login);
        await open(page, { lang: login ? 'en' : 'id' });
        for (const colorScheme of ['light', 'dark'] as const) {
          await page.emulateMedia({ colorScheme });
          const dialog = await popover(page);
          await expect(dialog.getByRole('button')).toHaveText(login ? [...WORLDS.en, 'Return to real time'] : WORLDS.id);
          await clean(page, '.mode-explainer');
          await page.keyboard.press('Escape');
          await clean(page, '.header');
        }
      }
    });
  });
}

test.describe('1280x800', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('an access token that ran out is refreshed on the way, at the start and under the command', async ({ page }) => {
    await signIn(page, 'operator', 'expired');
    const seen = await open(page);
    const dialog = await popover(page);
    await expect(dialog.getByRole('button', { name: RETURN })).toBeVisible();
    await signIn(page, 'operator', 'expired');
    seen.sent.length = 0;
    await dialog.getByRole('button', { name: RETURN }).click();
    await expect(dialog.getByRole('status')).toHaveText('Kembali ke waktu nyata diterima');
    expect(seen.sent.filter((r) => !r.startsWith('GET'))).toEqual(['POST /api/v1/control/realtime', 'POST /v1/session/refresh', 'POST /api/v1/control/realtime']);
  });

  test('a session that has ended: the control goes without a word and the focus moves to the clock', async ({ page }) => {
    await signIn(page, 'operator');
    const seen = await open(page);
    const dialog = await popover(page);
    const action = dialog.getByRole('button', { name: RETURN });
    await expect(action).toBeVisible();
    await signIn(page, 'operator', 'gone');
    await action.press('Enter');
    await expect(action).toHaveCount(0);
    await expect(dialog.getByRole('status')).toBeEmpty();
    await expect(dialog.locator('a, button')).toHaveText(WORLDS.id);
    await expect(page.locator('.clock')).toBeFocused();
    expect(seen.sent.filter((r) => r.includes('control'))).toHaveLength(1);
  });

  test('signed out elsewhere: the control goes when the tab gets the focus, without an error', async ({ page }) => {
    await signIn(page, 'operator');
    const seen = await open(page);
    const action = (await popover(page)).getByRole('button', { name: RETURN });
    await expect(action).toBeVisible();
    await page.context().clearCookies();
    await focusTab(page);
    await expect(action).toHaveCount(0);
    expect(seen.errors).toEqual([]);
  });

  test('a permission taken away meanwhile: refused, and the control goes', async ({ page }) => {
    await signIn(page, 'operator');
    await open(page);
    const dialog = await popover(page);
    await expect(dialog.getByRole('button', { name: RETURN })).toBeVisible();
    await signIn(page, 'viewer');
    await dialog.getByRole('button', { name: RETURN }).click();
    await expect(dialog.getByRole('status')).toHaveText('Tidak diizinkan mengendalikan simulasi');
    await expect(dialog.getByRole('button')).toHaveText(WORLDS.id);
  });

  test('no answer from the simulator is said beside the button, which works again', async ({ page }) => {
    await signIn(page, 'operator');
    await open(page);
    await page.route('**/api/v1/control/realtime', (route) =>
      route.fulfill({ status: 504, json: { reason: 'simulator_timeout' }, headers: { 'access-control-allow-origin': ORIGIN, 'access-control-allow-credentials': 'true' } }),
    );
    const dialog = await popover(page);
    await dialog.getByRole('button', { name: RETURN }).click();
    await expect(dialog.getByRole('status')).toHaveText('Tidak ada respons dari simulator');
    await page.unroute('**/api/v1/control/realtime');
    await dialog.getByRole('button', { name: RETURN }).click();
    await expect(dialog.getByRole('status')).toHaveText('Kembali ke waktu nyata diterima');
  });

  test('auth out of reach: the same page without the control and no error; asked again when the tab gets the focus', async ({ page }) => {
    await signIn(page, 'operator');
    await page.route('**/v1/session', (r) => r.abort());
    const seen = await open(page);
    expect(seen.errors).toEqual([]);
    const failed = page.waitForEvent('requestfailed', (r) => r.url().endsWith('/v1/session'));
    const dialog = await popover(page);
    await failed;
    await nextFrames(page, 2);
    await expect(dialog.locator('a, button')).toHaveText(WORLDS.id);
    await expect(dialog.getByRole('status')).toBeEmpty();
    // The browser itself reports a request that failed; no page can keep that line away. Nothing else may be there.
    expect(seen.errors.filter((e) => !e.startsWith('Failed to load resource: net::'))).toEqual([]);
    await page.unroute('**/v1/session');
    await focusTab(page);
    await expect(dialog.getByRole('button', { name: RETURN })).toBeVisible();
  });

  test('the capture orbit asks auth nothing', async ({ page }) => {
    await signIn(page, 'operator');
    const seen = await open(page, { query: { capture: 1 } });
    await expect(page.locator('.disclaimer-bar')).toBeVisible();
    await expect(page.locator('.header')).toHaveCount(0);
    expect(seen.sent).toEqual([]);
  });
});
