import AxeBuilder from '@axe-core/playwright';
import type { Page, WebSocketRoute } from '@playwright/test';
import type { Schemas } from '../src/contracts/types';
import { expect, gotoViewer, installDrawSwitch, setLang, snapshotAt, test, waitScene } from './helpers';

// Live build against e2e/fake-auth.ts (VIEW-18, decisions 221, 225): who is signed in, and who may return to real time.

const BASE = snapshotAt('07:16:30');
const at = (clock: Partial<Schemas['Clock']>) => JSON.stringify({ ...BASE, clock: { ...BASE.clock, ...clock } });
const SIMULATED = at({ mode: 'simulated', multiplier: 10 });
const REALTIME = at({ mode: 'realtime' });
const ORIGIN = `http://localhost:${process.env['PW_LIVE_PORT'] ?? 4174}`;
const RETURN = 'Kembali ke waktu nyata';

type Login = 'operator' | 'owner' | 'viewer';

/** Cookies as auth sets them (e2e/fake-auth.ts); `expired`: the access token has run out, `gone`: the refresh has too. */
async function signIn(page: Page, login: Login, state: 'valid' | 'expired' | 'gone' = 'valid'): Promise<void> {
  const cookie = { domain: 'localhost', httpOnly: true, sameSite: 'Lax' } as const;
  await page.context().clearCookies();
  await page.context().addCookies([
    ...(state === 'valid' ? [{ ...cookie, name: 'mrt3d_access', value: login, path: '/' }] : []),
    { ...cookie, name: 'mrt3d_refresh', value: state === 'gone' ? 'gone' : login, path: '/v1/session' },
  ]);
}

/** Opens the viewer on a stream that stands still; `sent` holds every request to auth and the api. */
async function open(page: Page, { lang = 'id', query = {} }: { lang?: 'id' | 'en'; query?: Record<string, string | number> } = {}) {
  const seen = { sent: [] as string[], sockets: [] as WebSocketRoute[] };
  page.on('request', (r) => {
    const { pathname } = new URL(r.url());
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

const isPhone = (page: Page) => page.viewportSize()!.width < 600;
/** The header's tools stand behind the menu button on a phone. */
async function tools(page: Page) {
  if (isPhone(page)) await page.getByRole('button', { name: /^Menu/ }).click();
  return page.locator('.header-tools');
}
async function popover(page: Page) {
  await page.locator('.mode-chip:visible').first().click();
  const dialog = page.locator('.mode-explainer');
  await expect(dialog).toBeVisible();
  await dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  return dialog;
}

/** What of the header is cut, squeezed or overlaps its neighbour. */
async function headerProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const band = document.querySelector('.header')!;
    const found: string[] = band.scrollWidth > band.clientWidth ? ['the band overflows'] : [];
    if (document.documentElement.scrollWidth > innerWidth) found.push('the page scrolls sideways');
    const parts = Array.from(band.querySelectorAll<HTMLElement>('.brand, .station-chip, .clock, .mode-chip, .retry-btn, .header-tools .header-control, .header-toggle'))
      .filter((el) => el.checkVisibility())
      .map((el) => ({ name: el.className, r: el.getBoundingClientRect(), el }));
    for (const { name, r, el } of parts) {
      if (r.left < 0 || r.right > innerWidth) found.push(`${name} is off screen`);
      if (!el.matches('.brand') && r.width < 30) found.push(`${name} is squeezed`);
      if (el.matches('.brand, .station-chip, .mode-chip, .retry-btn') && el.scrollWidth > el.clientWidth) found.push(`${name} is cut`);
    }
    parts.forEach((a, i) => {
      for (const b of parts.slice(i + 1)) {
        if (a.r.right > b.r.left + 0.5 && b.r.right > a.r.left + 0.5 && a.r.bottom > b.r.top + 0.5 && b.r.bottom > a.r.top + 0.5) found.push(`${a.name} overlaps ${b.name}`);
      }
    });
    return found;
  });
}

async function clean(page: Page, scope: string): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).include(scope).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  // Known exceptions: the clock's name has no seconds (src/hud/Clock.tsx); axe reads the station code and name as one word.
  const known = /class="header-control (clock|station-chip)"/;
  expect(violations.filter((v) => !(v.id === 'label-content-name-mismatch' && v.nodes.every((n) => known.test(n.html))))).toEqual([]);
}

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test('a visitor reads why, signs in, is back on the same view, and returns to real time', async ({ page }) => {
      const seen = await open(page, { query: { focus: 'ESC-P2' } });
      const dialog = await popover(page);
      await expect(dialog).toContainText('Untuk kembali ke waktu nyata, masuk dengan akun yang boleh mengendalikan simulasi.');
      await expect(dialog.getByRole('button')).toHaveCount(0);
      const link = dialog.getByRole('link', { name: 'Masuk' });
      if (isPhone(page)) expect((await link.boundingBox())!.height, 'touch target').toBeGreaterThanOrEqual(44);
      const before = page.url();
      await link.click();
      await waitScene(page);
      expect(page.url()).toBe(before);

      const action = (await popover(page)).getByRole('button', { name: RETURN });
      // Seen without scrolling, not cut by the sheet or the disclaimer.
      expect(await action.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return [r.top + 2, r.bottom - 2].every((y) => el.contains(document.elementFromPoint(r.x + r.width / 2, y)));
      }), 'action visible').toBe(true);
      const box = (await dialog.boundingBox())!;
      expect(box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width && box.y + box.height <= viewport.height, 'popover on screen').toBe(true);
      if (isPhone(page)) expect((await action.boundingBox())!.height, 'touch target').toBeGreaterThanOrEqual(44);
      await action.click();
      await expect(dialog.getByRole('status')).toHaveText('Kembali ke waktu nyata diterima');
      expect(seen.sent.filter((r) => r.includes('control'))).toEqual(['POST /api/v1/control/realtime']);
    });

    test('the header: "Masuk" for a visitor, then the name, "Admin" and "Keluar", a form post to auth that leads back', async ({ page }) => {
      const seen = await open(page);
      const visitor = await tools(page);
      await expect(visitor.getByRole('link', { name: 'Masuk' })).toHaveAttribute('href', /\/sign-in\?return_to=http%3A%2F%2Flocalhost%3A\d+%2F%3FtestHooks%3D1&theme=system&lang=id$/);
      await expect(visitor.getByRole('link', { name: 'Admin' })).toHaveCount(0);
      await signIn(page, 'owner');
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      const header = page.locator('.header-tools');
      await expect(header.getByRole('link', { name: 'Akun: Raden Ajeng Kartini Djojo Adhiningrat Sosroningrat' })).toHaveAttribute('href', /\/account\?theme=system&lang=id$/);
      await expect(header.getByRole('link', { name: 'Admin' })).toHaveAttribute('href', /\/admin\?theme=system&lang=id$/);
      const before = page.url();
      await header.getByRole('button', { name: 'Keluar' }).click();
      await page.getByRole('link', { name: 'back' }).click();
      await waitScene(page);
      expect(page.url()).toBe(before);
      await expect((await tools(page)).getByRole('link', { name: 'Masuk' })).toBeVisible();
      expect(seen.sent).toContain('POST /v1/session/sign-out');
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
      await page.keyboard.press('Tab');
      await expect(dialog.getByRole('button', { name: RETURN })).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(dialog.getByRole('status')).toHaveText('Kembali ke waktu nyata diterima');
      await page.keyboard.press('Escape');
      await expect(chip).toBeFocused();
      await page.keyboard.press('Enter');
      await page.keyboard.press('Tab');
      sockets.at(-1)!.send(REALTIME);
      await expect(page.locator('.mode-chip')).toHaveCount(0);
      await expect(page.locator('.clock')).toBeFocused();
      await expect(dialog).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(page.locator('.clock')).toBeFocused();
    });

    for (const lang of ['id', 'en'] as const) {
      test(`axe, and everything fits, in both themes (${lang})`, async ({ page }) => {
        for (const login of [null, 'owner'] as const) {
          if (login) await signIn(page, login);
          await open(page, { lang });
          for (const colorScheme of ['light', 'dark'] as const) {
            await page.emulateMedia({ colorScheme });
            await popover(page);
            await clean(page, '.mode-explainer');
            await page.keyboard.press('Escape');
            await tools(page);
            await expect(page.locator('.account-tool').first()).toBeVisible();
            expect(await headerProblems(page)).toEqual([]);
            await clean(page, '.header');
            await page.keyboard.press('Escape');
          }
        }
      });
    }
  });
}

test('from 600 px up: the header is whole for a visitor and a signed-in person, also without a connection from 720 px', async ({ page }) => {
  for (const login of [null, 'owner'] as const) {
    if (login) await signIn(page, login);
    for (const lang of ['id', 'en'] as const) {
      const { sockets } = await open(page, { lang });
      await expect(page.locator('.account-tool').first()).toBeAttached();
      for (const state of ['simulated', 'disconnected'] as const) {
        if (state === 'disconnected') {
          await page.routeWebSocket(/\/api\/v1\/stream$/, (ws) => ws.close());
          await sockets.at(-1)!.close();
          await expect(page.locator('.header .mode-chip')).toHaveAttribute('data-mode', 'disconnected');
        }
        for (const width of [...(state === 'simulated' ? [600, 719] : []), 720, 899, 900, 1024, 1199, 1200, 1280, 1440]) {
          await page.setViewportSize({ width, height: 800 });
          expect.soft(await headerProblems(page), `${login ?? 'visitor'} ${lang} ${state} ${width}`).toEqual([]);
        }
      }
      await page.unrouteAll();
    }
  }
});

test.describe('1280x800', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('a person without the permission is told so, without a way to sign in', async ({ page }) => {
    await signIn(page, 'viewer');
    await open(page);
    const dialog = await popover(page);
    await expect(dialog).toContainText('Akun ini tidak punya izin mengendalikan simulasi.');
    await expect(dialog.locator('a, button')).toHaveCount(0);
  });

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

  test('a session that has ended says so, with the way back in; the header follows', async ({ page }) => {
    await signIn(page, 'operator');
    const seen = await open(page);
    const dialog = await popover(page);
    await signIn(page, 'operator', 'gone');
    await dialog.getByRole('button', { name: RETURN }).press('Enter');
    await expect(dialog.getByRole('status')).toHaveText('Sesi berakhir. Masuk lagi untuk kembali ke waktu nyata.');
    await expect(dialog.getByRole('link', { name: 'Masuk' })).toBeVisible();
    await expect(page.locator('.clock')).toBeFocused();
    await expect(page.locator('.header-tools').getByRole('link', { name: 'Masuk' })).toBeVisible();
    expect(seen.sent.filter((r) => r.includes('control'))).toHaveLength(1);
  });

  test('a permission taken away meanwhile: refused, and the button goes', async ({ page }) => {
    await signIn(page, 'operator');
    await open(page);
    const dialog = await popover(page);
    await expect(dialog.getByRole('button', { name: RETURN })).toBeVisible();
    await signIn(page, 'viewer');
    await dialog.getByRole('button', { name: RETURN }).click();
    await expect(dialog).toContainText('Akun ini tidak punya izin mengendalikan simulasi.');
    await expect(dialog.getByRole('button')).toHaveCount(0);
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

  test('auth out of reach: a visitor, asked again when the tab gets the focus', async ({ page }) => {
    await signIn(page, 'operator');
    await page.route('**/v1/session', (r) => r.abort());
    await open(page);
    const header = page.locator('.header-tools');
    await expect(header.getByRole('link', { name: 'Masuk' })).toBeVisible();
    await page.unroute('**/v1/session');
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(header.getByRole('link', { name: 'Akun: Operator One' })).toBeVisible();
  });

  test('the capture orbit shows no account and asks auth nothing', async ({ page }) => {
    await signIn(page, 'operator');
    const seen = await open(page, { query: { capture: 1 } });
    await expect(page.locator('.disclaimer-bar')).toBeVisible();
    await expect(page.locator('.header, .account-tool')).toHaveCount(0);
    expect(seen.sent).toEqual([]);
  });
});
