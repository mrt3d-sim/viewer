import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { ASSET_IDS, CROWD_IDS } from '../src/assets/manifest';
import {
  catalog,
  DISCLAIMER_ID,
  expect,
  gotoViewer,
  installDrawSwitch,
  MOBILE_VIEWPORT,
  openViewer,
  popup,
  recordingBetween,
  serveFixture,
  simTime,
  snapshotAt,
  test,
  waitScene,
} from './helpers';

const id = catalog('id');
const CREDIT = '© OpenStreetMap contributors';
const t = (key: string, params: Record<string, string | number> = {}) => id[key]!.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name]));

/** The cookie of all apps, as if it had been chosen in one of them. */
const prefer = (page: Page, value: string) => page.context().addCookies([{ name: 'mrt3d_prefs', value, domain: 'localhost', path: '/' }]);

async function expectNoViolations(page: Page, scope = 'body'): Promise<void> {
  const { violations } = await new AxeBuilder({ page })
    .include(scope)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    // The clock's name leaves out the seconds, so that it is not read out every second (decision 113).
    .disableRules(['label-content-name-mismatch'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

/** Parts of the page that lie over each other, and text that is cut off or leaves the window. */
function crowded(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const shown = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility === 'visible';
    };
    /** The part of it that shows: toasts without room are clipped by their stack. */
    const visible = (el: Element) => {
      const { left, right, top, bottom } = el.getBoundingClientRect();
      const r = { left, right, top, bottom };
      for (let up = el.parentElement; up; up = up.parentElement) {
        if (getComputedStyle(up).overflowX === 'visible') continue;
        const c = up.getBoundingClientRect();
        r.top = Math.max(r.top, c.top);
        r.bottom = Math.min(r.bottom, c.bottom);
      }
      return r;
    };
    const name = (el: Element) => `${el.tagName.toLowerCase()}.${el.getAttribute('class')?.split(' ').join('.') ?? ''}`;
    const bad = new Set<string>();
    // The map credit may stand in the disclaimer's bar, beside its text.
    const parts = ['.header', '.replay-bar', '.floor-switch', '.camera-toolbar', '.station-panel[data-expanded="true"]', '.panel-tab', '.bottom-sheet', '.occupancy-strip:not([data-compact])', '.toast', '.world-credit a', '.disclaimer-bar p']
      .flatMap((selector) => Array.from(document.querySelectorAll(selector)))
      .filter(shown)
      .map((el) => ({ el, r: visible(el) }))
      .filter(({ r }) => r.bottom > r.top);
    parts.forEach(({ el, r }, i) => {
      if (r.left < -0.5 || r.right > innerWidth + 0.5 || r.top < -0.5 || r.bottom > innerHeight + 0.5) bad.add(`${name(el)} leaves the window`);
      for (const other of parts.slice(i + 1)) {
        const o = other.r;
        if (r.left < o.right - 0.5 && r.right > o.left + 0.5 && r.top < o.bottom - 0.5 && r.bottom > o.top + 0.5) bad.add(`${name(el)} and ${name(other.el)} touch`);
      }
    });
    const bar = document.querySelector('.disclaimer-bar')!.getBoundingClientRect();
    for (const menu of Array.from(document.querySelectorAll('.menu, .header-tools[data-open="true"], .tour, .popup-box')).filter(shown)) {
      const r = visible(menu);
      if (r.left < -0.5 || r.right > innerWidth + 0.5 || r.top < -0.5 || r.bottom > bar.top + 0.5) bad.add(`${name(menu)} has no room`);
    }
    const texts = document.createTreeWalker(document.querySelector('.app')!, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node; node = texts.nextNode()) {
      const el = node.parentElement!;
      if (!node.textContent!.trim() || !shown(el) || el.closest('.sr-only, svg')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const r = range.getBoundingClientRect();
      const what = `${name(el)} "${node.textContent!.trim().slice(0, 24)}"`;
      if (r.left < -0.5 || r.right > innerWidth + 0.5) bad.add(`${what} leaves the window`);
      const box = el.closest('button, a, .status-badge, .disclaimer-bar') ?? el;
      if (getComputedStyle(box).display !== 'inline' && (r.top < box.getBoundingClientRect().top - 1.5 || r.bottom > box.getBoundingClientRect().bottom + 1.5)) bad.add(`${what} is higher than its box`);
      for (let up: HTMLElement | null = el; up; up = up.parentElement) {
        if (getComputedStyle(up).overflowX === 'visible') continue;
        const c = up.getBoundingClientRect();
        if (r.left < c.left - 0.5 || r.right > c.right + 0.5) bad.add(`${what} is cut by ${name(up)}`);
      }
    }
    return [...bad];
  });
}

test('the panel: every choice works at once, stays after a reload, and all go back together', async ({ page }) => {
  await installDrawSwitch(page, false);
  await serveFixture(page, [snapshotAt('07:16:30')]);
  await openViewer(page);
  const root = page.locator('html');
  const button = page.getByRole('button', { name: id['a11y.title']!, exact: true });
  const panel = page.getByRole('dialog', { name: id['a11y.title']! });
  const size = panel.getByRole('radio', { name: id['a11y.text.larger']!, exact: true });
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(panel).toBeVisible();
  // By keyboard: past the close button to the sizes, two steps on, then the switches.
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(size).toBeChecked();
  await expect(root).toHaveCSS('font-size', '22px');
  for (const name of ['contrast', 'motion', 'links', 'focus']) {
    await page.keyboard.press('Tab');
    await expect(panel.getByRole('switch', { name: id[`a11y.${name}`]! })).toBeFocused();
    await page.keyboard.press('Space');
  }
  await expect(root).toHaveAttribute('data-contrast', 'more');
  await expect(panel).toHaveCSS('background-color', /^rgb\((255, 255, 255|0, 0, 0)\)$/);
  await expect(panel.getByRole('link', { name: id['a11y.more']! })).toHaveAttribute('href', /\/aksesibilitas\/\?/);
  await panel.getByRole('switch', { name: id['a11y.announce']! }).click();
  await expectNoViolations(page, '.a11y-menu');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);

  await page.reload();
  await expect(root).toHaveAttribute('data-text', 'larger');
  const [prefs] = await page.context().cookies();
  expect(prefs?.value).toBe('text=larger&contrast=more&motion=less&links=underline&focus=strong&announce=off');
  await expect(page.locator('.announcer')).toHaveCount(0);
  await button.click();
  await panel.getByRole('button', { name: id['a11y.reset']! }).click();
  await expect(root).toHaveCSS('font-size', '16px');
  await expect(page.locator('.announcer')).toHaveCount(1);
  // The panel goes with the 3D view, so the focus moves to what came instead.
  await panel.getByRole('switch', { name: id['a11y.view']! }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await expect(page.locator('canvas')).toHaveCount(0);
});

test('text only: the station in words, without a file of the 3D view and without WebGL, until it is asked for', async ({ page }) => {
  // A station whose files never arrive: what counts is whether they are asked for.
  const files: string[] = [];
  const lods = (name: string) => [0, 1, 2].map((level) => ({ level, path: `h/${name}-${level}.glb`, bytes: 1 }));
  await page.route('**/assets/manifest.json', (r) => r.fulfill({ json: { schemaVersion: 1, assets: [...ASSET_IDS, ...CROWD_IDS].map((name) => ({ id: name, lods: lods(name) })) } }));
  await page.route('**/assets/h/**', (r) => void files.push(r.request().url()));
  await page.addInitScript(() => {
    const contexts: string[] = [];
    Object.assign(window, { contexts });
    const original = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, ...args: unknown[]) => unknown;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
      contexts.push(String(args[0]));
      return original.apply(this, args);
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
  const drawn = () => page.evaluate(() => (window as unknown as { contexts: string[] }).contexts.filter((c) => c.startsWith('webgl')).length);

  await prefer(page, 'view=text');
  await serveFixture(page, [snapshotAt('07:06:00')]);
  // "Lihat di 3D" of the dashboard: the text names the floor of the object, until one is chosen.
  await gotoViewer(page, { focus: 'GATE-1' });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Stasiun Bundaran HI dalam teks');
  await expect(page.locator('#station-summary')).toContainText('Lantai yang terlihat: Concourse.');
  await expect(page.getByRole('listitem').filter({ hasText: 'Kereta TS-12, jalur 1' })).toBeVisible();
  await expect(page.getByText(DISCLAIMER_ID)).toBeInViewport({ ratio: 1 });
  await page.getByRole('button', { name: id['floor.platform']!, exact: true }).click();
  await expect(page.locator('#station-summary')).toContainText('Lantai yang terlihat: Peron.');
  expect(new URL(page.url()).searchParams.get('focus')).toBeNull();
  await expectNoViolations(page);
  await expect(page.locator('canvas')).toHaveCount(0);
  expect(files).toEqual([]);
  expect(await drawn()).toBe(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.header-toggle').click();
  await page.getByRole('button', { name: id['a11y.title']!, exact: true }).click();
  const inPanel = page.getByRole('dialog', { name: id['a11y.title']! }).getByRole('button');
  await expect(inPanel, 'to close it, and to take all back').toHaveCount(2);
  const small = (all: Element[]) =>
    all.filter((el) => Math.min(el.getBoundingClientRect().width, el.getBoundingClientRect().height) < 44).map((el) => el.ariaLabel ?? el.textContent);
  expect(await page.locator('.text-view .btn-small').or(inPanel).evaluateAll(small), 'touch targets').toEqual([]);
  await page.setViewportSize({ width: 1280, height: 800 });

  await page.getByRole('button', { name: id['text.show3d']! }).click();
  await expect.poll(() => files.length, { message: 'the 3D view asks for its files' }).toBeGreaterThan(0);
  await expect.poll(drawn, { message: 'and starts WebGL', timeout: 30_000 }).toBeGreaterThan(0);
  await expect(page.locator('html')).not.toHaveAttribute('data-view');

  // To the words again while the files are on their way: they are given up. The floor is the one chosen last, not that of the link or where the camera waits.
  const givenUp: string[] = [];
  page.on('requestfailed', (r) => void (r.url().includes('/assets/h/') && givenUp.push(r.url())));
  const asked = files.length;
  await page.evaluate(() => (window as unknown as { sharePref(name: string, value: string): void }).sharePref('view', 'text'));
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await expect(page.locator('#station-summary')).toContainText('Lantai yang terlihat: Peron.');
  await expect.poll(() => givenUp.length).toBe(asked);
  expect(files).toHaveLength(asked);
});

test('announcements: silent during the tour, then the outage, then the next train', async ({ page }) => {
  await installDrawSwitch(page, false);
  const start = await serveFixture(page, recordingBetween('07:04:50', '07:08:00'), true);
  // Under 10, from where on only faults are told.
  await openViewer(page, { mockRate: 9 });
  await page.evaluate(() => {
    const said: string[] = [];
    Object.assign(window, { said });
    const voice = document.querySelector('.announcer')!;
    new MutationObserver(() => voice.textContent && said.push(voice.textContent)).observe(voice, { childList: true, subtree: true });
  });
  const said = () => page.evaluate(() => (window as unknown as { said: string[] }).said);
  await page.getByRole('button', { name: id['help.title']! }).click();
  await page.getByRole('button', { name: id['tour.open']! }).click();
  await expect(page.locator('.tour')).toBeVisible();
  start();
  await expect(page.locator('.toast')).toHaveCount(1, { timeout: 30_000 });
  await page.waitForTimeout(1500);
  expect(await said(), 'nothing while the tour is open').toEqual([]);
  await page.keyboard.press('Escape');
  await expect(page.locator('.tour')).toHaveCount(0);
  const outage = t('say.fault', { alert: t('alert.facility_out_of_service', { facility: 'Eskalator 2, peron' }) });
  await expect.poll(async () => (await said()).slice(0, 2), { timeout: 40_000 }).toEqual([outage, t('say.arrived', { id: 'TS-13', track: 2 })]);
  await expect(page.locator('.toast-stack [role]'), 'one voice').toHaveCount(0);
});

test('keyboard: everything on the page is reached, in view and with its ring whole', async ({ page }) => {
  await prefer(page, 'focus=strong');
  await page.addInitScript(() => localStorage.setItem('panel', 'open'));
  await installDrawSwitch(page, false);
  await serveFixture(page, [snapshotAt('07:06:00')]);
  await openViewer(page);
  // It takes the focus with it when it goes, as the camera leaves the street.
  await expect(page.getByRole('link', { name: CREDIT })).toHaveCount(0);
  const visited: string[] = [];
  const faults: string[] = [];
  for (let i = 0; i < 80; i++) {
    await page.keyboard.press('Tab');
    const stop = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      if (el === document.body) return null;
      const again = el.dataset['walked'] === 'true';
      el.dataset['walked'] = 'true';
      const css = getComputedStyle(el);
      const out = parseFloat(css.outlineWidth) + parseFloat(css.outlineOffset);
      const r = el.getBoundingClientRect();
      const ring = { left: r.left - out, right: r.right + out, top: r.top - out, bottom: r.bottom + out };
      const cuts: string[] = [];
      if (parseFloat(css.outlineWidth) !== 4) cuts.push('no strong ring');
      if (ring.left < 0 || ring.top < 0 || ring.right > innerWidth || ring.bottom > innerHeight) cuts.push('ring cut by the window');
      for (let up = el.parentElement; up; up = up.parentElement) {
        if (getComputedStyle(up).overflowX === 'visible') continue;
        const c = up.getBoundingClientRect();
        if (ring.left < c.left - 0.5 || ring.right > c.right + 0.5 || ring.top < c.top - 0.5 || ring.bottom > c.bottom + 0.5) cuts.push(`ring cut by .${up.className}`);
      }
      const name = el.getAttribute('aria-label') ?? el.textContent.trim().slice(0, 30);
      return { name: `${el.tagName.toLowerCase()} ${name}`, cuts, again };
    });
    if (!stop || stop.again) break;
    visited.push(stop.name);
    faults.push(...stop.cuts.map((c) => `${stop.name}: ${c}`));
  }
  expect(faults).toEqual([]);
  expect(visited.length, visited.join(', ')).toBeGreaterThan(15);
  // What Tab passes over belongs to a group that has a stop: its arrows lead there.
  const left = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('.app :is(button, a[href], input, [tabindex])'))
      .filter((el) => el.checkVisibility({ visibilityProperty: true }) && !el.closest('.sr-only') && el.dataset['walked'] !== 'true')
      .filter((el) => !el.closest('[role="radiogroup"], [role="tablist"], [role="toolbar"]')?.querySelector('[data-walked]'))
      .map((el) => el.outerHTML.slice(0, 120)),
  );
  expect(left).toEqual([]);

  // A floor, a train, and its popup, which gives the focus back.
  await page.locator('[data-floor="street"]').focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('[data-floor="concourse"]')).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('tab', { name: id['panel.tab.station']!, exact: false }).first().focus();
  await page.keyboard.press('ArrowRight');
  const row = page.locator('.panel-row[data-target="train:TS-12"]').first();
  await row.focus();
  await page.keyboard.press('Enter');
  const card = popup(page, 'train:TS-12');
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: id['popup.close']! }).focus();
  await page.keyboard.press('Enter');
  await expect(card).toHaveCount(0);
  await expect(row).toBeFocused();
  expect(await simTime(page)).toBe('07:06:00');
});

test('axe finds nothing on the whole page, with the panel open and high contrast; the number on the bell reads in every theme', async ({ page }) => {
  await prefer(page, 'contrast=more&theme=light');
  await page.addInitScript(() => localStorage.setItem('panel', 'open'));
  await installDrawSwitch(page, false);
  await serveFixture(page, [snapshotAt('07:06:00')]);
  await openViewer(page);
  await expectNoViolations(page);

  // axe passes over it, because the button says the number in words.
  const contrast = (theme: string, more: boolean) =>
    page.evaluate(
      ([t, m]) => {
        const root = document.documentElement;
        root.dataset['theme'] = t;
        if (m) root.dataset['contrast'] = 'more';
        else delete root.dataset['contrast'];
        const css = getComputedStyle(document.querySelector('.bell .bell-count')!);
        const [light, dark] = [css.color, css.backgroundColor]
          .map((color) => {
            const [r, g, b] = color.match(/[\d.]+/g)!.map((v) => (Number(v) / 255 <= 0.04045 ? Number(v) / 255 / 12.92 : ((Number(v) / 255 + 0.055) / 1.055) ** 2.4));
            return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
          })
          .sort((a, b) => b - a);
        return (light! + 0.05) / (dark! + 0.05);
      },
      [theme, more] as const,
    );
  for (const theme of ['light', 'dark']) {
    expect(await contrast(theme, false), theme).toBeGreaterThanOrEqual(4.5);
    expect(await contrast(theme, true), `${theme}, high contrast`).toBeGreaterThanOrEqual(7);
  }
});

for (const viewport of [{ width: 320, height: 640 }, MOBILE_VIEWPORT, { width: 640, height: 400 }, { width: 720, height: 780 }, { width: 1280, height: 800 }]) {
  const phone = viewport.width < 600;
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport, hasTouch: phone, isMobile: phone });

    test('larger text: nothing lies over anything else and nothing is cut, whatever is open', async ({ page }, testInfo) => {
      test.setTimeout(180_000);
      await installDrawSwitch(page, false);
      await serveFixture(page, [snapshotAt('07:06:00')]);
      await gotoViewer(page, { world: 1 });
      await waitScene(page);
      const dock = page.locator(phone ? '.sheet-handle' : '.panel-tab');
      const button = (name: string) => page.getByRole('button', { name, exact: true });
      const states: [string, () => Promise<void>][] = [
        ['start', async () => {}],
        [
          'panel',
          async () => {
            if (phone) await page.locator('.header-toggle').click();
            await button(id['a11y.title']!).click();
          },
        ],
        ['views', () => button(id['camera.views']!).click()],
        ['help', () => button(id['help.title']!).click()],
        [
          'tour',
          async () => {
            await button(id['help.title']!).click();
            await button(id['tour.open']!).click();
          },
        ],
        ['dock', () => dock.click()],
      ];
      // What a small window has no room for at the normal size either is not the larger text's doing.
      const before = new Map<string, string[]>();
      for (const size of ['', 'large', 'larger']) {
        await page.evaluate((v) => (window as unknown as { sharePref(name: string, value: string): void }).sharePref('text', v), size);
        await expect(page.locator('.toast')).toHaveCount(1);
        for (const [what, open] of states) {
          await open();
          await page.screenshot({ path: testInfo.outputPath(`${size || 'normal'}-${what}.png`) });
          if (size) await expect.soft.poll(async () => (await crowded(page)).filter((c) => !before.get(what)!.includes(c)), { message: `${size}, ${what}` }).toEqual([]);
          else before.set(what, await crowded(page));
          await expect.soft(page.getByText(DISCLAIMER_ID)).toBeInViewport({ ratio: 1 });
          if (what === 'start') await expect.soft(page.getByRole('link', { name: CREDIT })).toBeInViewport({ ratio: 1 });
          await page.keyboard.press('Escape');
          await page.keyboard.press('Escape');
        }
        // Half, full, and down again; the panel folds at once.
        if (!phone) await page.locator('.panel-collapse').click();
        else while ((await page.locator('.bottom-sheet').getAttribute('data-snap')) !== 'peek') await dock.click();
      }
    });
  });
}
