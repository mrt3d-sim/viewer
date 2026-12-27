import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { CHOICES, WORDS } from '../src/a11y/a11y.js';
import { ASSET_IDS, CROWD_IDS } from '../src/assets/manifest';
import {
  advanceState,
  catalog,
  DISCLAIMER_EN,
  DISCLAIMER_ID,
  expect,
  facilityOutage,
  gotoViewer,
  installDrawSwitch,
  MOBILE_VIEWPORT,
  openViewer,
  popup,
  recordingBetween,
  serveFixture,
  serveStates,
  simTime,
  snapshotAt,
  test,
  waitScene,
  withOutages,
} from './helpers';

const id = catalog('id');
/** The panel is one file in five apps (platform/design/a11y.js) and tested in web. Here is what this app does with it. */
const words = WORDS.id;
const CREDIT = '© OpenStreetMap contributors';
const t = (key: string, params: Record<string, string | number> = {}) => id[key]!.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name]));

/** The cookie of all apps, as if it had been chosen in one of them. */
const prefer = (page: Page, value: string) => page.context().addCookies([{ name: 'mrt3d_prefs', value, domain: 'localhost', path: '/' }]);
const button = (page: Page) => page.getByRole('button', { name: words.title, exact: true });
const panel = (page: Page) => page.getByRole('dialog', { name: words.title });

/** Before the page opens: a voice that writes down what it says, and ends each piece at once; `long` lasts until the test calls `finish`. */
const fakeVoice = (page: Page, long = '') =>
  page.addInitScript((lasts) => {
    const spoken: string[] = [];
    const speak = (piece: SpeechSynthesisUtterance) => {
      spoken.push(piece.text);
      const finish = () => {
        piece.onstart?.(new Event('start') as SpeechSynthesisEvent);
        piece.onend?.(new Event('end') as SpeechSynthesisEvent);
      };
      if (piece.text === lasts) Object.assign(window, { finish });
      else setTimeout(finish);
    };
    const voice = { lang: 'id-ID', name: 'Damayanti', localService: true, default: true };
    Object.defineProperty(window, 'speechSynthesis', { value: Object.assign(new EventTarget(), { getVoices: () => [voice], speak, cancel: () => {} }) });
    Object.assign(window, { spoken, SpeechSynthesisUtterance: function (this: { text: string }, text: string) { this.text = text; } });
  }, long);
const spoken = (page: Page) => page.evaluate(() => (window as unknown as { spoken: string[] }).spoken);
/** Starts "Bacakan": the panel closes at the first sound. */
async function listen(page: Page): Promise<void> {
  await button(page).click();
  await panel(page).getByRole('button', { name: words.start }).click();
  await expect(panel(page)).toHaveCount(0);
}

async function expectNoViolations(page: Page, scope = 'body'): Promise<void> {
  const { violations } = await new AxeBuilder({ page })
    .include(scope)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    // The clock's name leaves out the seconds, so that it is not read out every second (decision 113).
    .disableRules(['label-content-name-mismatch'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

/** The tools of the camera that lie under the header, the sheet at rest or the disclaimer. */
const coveredTools = (page: Page) =>
  page.locator('.cam-tool:visible').evaluateAll((tools) => {
    const top = document.querySelector('.header')!.getBoundingClientRect().bottom;
    const bottom = (document.querySelector('.bottom-sheet') ?? document.querySelector('.disclaimer-bar')!).getBoundingClientRect().top;
    return tools.filter((tool) => tool.getBoundingClientRect().top < top || tool.getBoundingClientRect().bottom > bottom).map((tool) => tool.getAttribute('aria-label'));
  });

/** The messages whose first words are above their room, or in a column of single letters. */
const cutMessages = (page: Page) => page.locator('.toast:visible').evaluateAll((toasts) => toasts.filter((toast) => (toast as HTMLElement).offsetTop < 0 || toast.clientWidth < 200).map((toast) => toast.textContent));

/** Parts of the page that lie over each other, and text that is cut off or leaves the window. */
function crowded(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const shown = (el: Element) => {
      const r = el.getBoundingClientRect();
      // A message without room is in a second column of its stack, which is not drawn: it waits in the bell.
      const toast = el.closest<HTMLElement>('.toast');
      if (toast && toast.offsetLeft >= toast.parentElement!.clientWidth) return false;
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
    const parts = ['.header', '.replay-bar', '.floor-switch', '.camera-toolbar', '.station-panel[data-expanded="true"]', '.panel-tab', '.bottom-sheet', '.occupancy-strip[data-compact="false"]', '.toast', '.world-credit a', '.disclaimer-bar p']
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
    for (const menu of Array.from(document.querySelectorAll('.menu, .a11y-menu, .header-sheet, .tour, .popup-box')).filter(shown)) {
      const r = visible(menu);
      if (r.left < -0.5 || r.right > innerWidth + 0.5 || r.top < -0.5 || r.bottom > bar.top + 0.5) bad.add(`${name(menu)} has no room`);
    }
    const sheet = document.querySelector('.bottom-sheet')?.getBoundingClientRect();
    if (sheet && sheet.bottom < bar.top - 0.01) bad.add('the scene shows between the sheet and the disclaimer');
    for (const plot of Array.from(document.querySelectorAll('.strip-plot')).filter(shown)) {
      if (plot.getBoundingClientRect().bottom > plot.closest('.occupancy-strip')!.getBoundingClientRect().bottom + 0.5) bad.add('the chart leaves its strip');
    }
    for (const kpi of Array.from(document.querySelectorAll('.kpi + .kpi')).filter(shown)) {
      const range = document.createRange();
      range.selectNodeContents(kpi.previousElementSibling!);
      const [r, o] = [range.getBoundingClientRect(), kpi.getBoundingClientRect()];
      if (r.right > o.left && r.top < o.bottom && r.bottom > o.top) bad.add(`${kpi.previousElementSibling!.textContent} lies over the next figure`);
    }
    const said: { el: Element; what: string; lines: DOMRect[] }[] = [];
    const texts = document.createTreeWalker(document.querySelector('.app')!, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node; node = texts.nextNode()) {
      const el = node.parentElement!;
      if (!node.textContent!.trim() || !shown(el) || el.closest('.sr-only, svg')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const r = range.getBoundingClientRect();
      const what = `${name(el)} "${node.textContent!.trim().slice(0, 24)}"`;
      said.push({ el, what, lines: Array.from(range.getClientRects()) });
      if (r.left < -0.5 || r.right > innerWidth + 0.5) bad.add(`${what} leaves the window`);
      const card = el.closest('.menu, .header-sheet, .popup-card, .panel-row')?.getBoundingClientRect();
      if (card && (r.left < card.left - 0.5 || r.right > card.right + 0.5)) bad.add(`${what} leaves its card`);
      const box = el.closest('button, a, .status-badge, .disclaimer-bar') ?? el;
      if (getComputedStyle(box).display !== 'inline' && (r.top < box.getBoundingClientRect().top - 1.5 || r.bottom > box.getBoundingClientRect().bottom + 1.5)) bad.add(`${what} is higher than its box`);
      for (let up: HTMLElement | null = el; up; up = up.parentElement) {
        if (getComputedStyle(up).overflowX === 'visible') continue;
        const c = up.getBoundingClientRect();
        if (r.left < c.left - 0.5 || r.right > c.right + 0.5) bad.add(`${what} is cut by ${name(up)}`);
      }
    }
    const card = (el: Element) => el.closest('.menu, .popup-card, .station-panel');
    said.forEach(({ el, what, lines }, i) => {
      for (const other of said.slice(i + 1)) {
        if (!card(el) || card(el) !== card(other.el)) continue;
        if (lines.some((r) => other.lines.some((o) => r.left < o.right - 1 && r.right > o.left + 1 && r.top < o.bottom - 1 && r.bottom > o.top + 1))) bad.add(`${what} and ${other.what} lie over each other`);
      }
    });
    const list = document.querySelector('.panel-body');
    const end = list && list.getBoundingClientRect().right - parseFloat(getComputedStyle(list).paddingRight);
    for (const row of Array.from(list?.querySelectorAll('.panel-row, h3') ?? []).filter(shown)) if (row.getBoundingClientRect().right > end! + 0.5) bad.add(`${name(row)} is wider than its list`);
    for (const box of Array.from(document.querySelectorAll('.app *')).filter(shown)) {
      if (/auto|scroll/.test(getComputedStyle(box).overflowX) && box.scrollWidth > box.clientWidth + 1) bad.add(`${name(box)} can be pushed sideways`);
    }
    return [...bad];
  });
}

test('the panel by keyboard: every choice works at once and before the first paint of the next page, and all go back together', async ({ page }) => {
  await installDrawSwitch(page, false);
  await serveFixture(page, [snapshotAt('07:16:30')]);
  await openViewer(page);
  const root = page.locator('html');
  const marks = () => page.evaluate(() => ({ ...document.documentElement.dataset }));
  const tabTo = async (target: Locator) => {
    for (let n = 0; n < 12 && !(await target.evaluate((el) => el === document.activeElement)); n++) await page.keyboard.press('Tab');
    await expect(target).toBeFocused();
  };
  const option = (name: string) => panel(page).getByRole('switch', { name: words[name] });
  await button(page).focus();
  await page.keyboard.press('Enter');
  await expect(panel(page)).toBeFocused();
  await tabTo(panel(page).getByRole('radio', { name: words['text_'], exact: true }));
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(root).toHaveCSS('font-size', '22px');
  // "Tampilan 3D sebagai teks" comes last: the page starts anew with it.
  const { text, view, ...others } = CHOICES;
  for (const name of Object.keys(others)) {
    await tabTo(option(name));
    await page.keyboard.press('Space');
  }
  const all = Object.fromEntries(Object.entries({ text, ...others }).map(([name, values]) => [name, values.at(-1)!]));
  expect(await marks()).toEqual(all);
  await expect(panel(page)).toHaveCSS('background-color', /^rgb\((255, 255, 255|0, 0, 0)\)$/);
  await expect(panel(page).getByRole('link', { name: words.more })).toHaveAttribute('href', /\/aksesibilitas\/\?/);
  await expect(page.locator('.announcer')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
  await expect(button(page)).toBeFocused();
  const [prefs] = await page.context().cookies();
  expect(prefs?.value).toBe(new URLSearchParams(all).toString());

  // With the app's script held back only the head script can have marked the page.
  await page.route('**/app/index-*.js', (r) => r.abort());
  await page.reload({ waitUntil: 'domcontentloaded' });
  expect(await marks()).toEqual(all);
  await page.unroute('**/app/index-*.js');
  await page.reload();

  await button(page).click();
  await panel(page).getByRole('button', { name: words.reset }).click();
  await expect(root).toHaveCSS('font-size', '16px');
  expect(await marks()).toEqual({});
  await expect(page.locator('.announcer')).toHaveCount(1);
  // The panel goes with the 3D view, so the focus moves to what came instead.
  await option('view').focus();
  expect(view).toEqual(['text']);
  await page.keyboard.press('Space');
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await expect(page.locator('canvas')).toHaveCount(0);
});

test('"Bacakan" reads the station in words, then says what is announced; Escape stops it before it closes the panel', async ({ page }) => {
  await fakeVoice(page);
  await prefer(page, 'view=text');
  const before = snapshotAt('07:03:00');
  await serveStates(page, [before, withOutages(before, [facilityOutage('ESC-P2', 'critical', 1)])]);
  await gotoViewer(page);
  await expect(page.locator('#station-summary')).toContainText('WIB');
  const root = page.locator('html');
  await listen(page);
  await expect(root, 'after the last word it goes on listening').toHaveAttribute('data-speech', 'waiting');
  const read = await spoken(page);
  expect(read.slice(0, 3)).toEqual(['Stasiun Bundaran HI dalam teks', expect.stringMatching(/^Pukul 07\.0\d WIB\.$/), 'Hari kerja.']);
  expect(read).toEqual(expect.arrayContaining(['Kereta sekarang', 'Fasilitas yang tidak beroperasi', 'Peringatan aktif']));
  expect(read.filter((piece) => [id['text.show3d'], id['floor.street'], id['floor.platform']].includes(piece)), 'no button').toEqual([]);
  expect(read.join(' '), 'nor the link to the form').not.toContain(id['help.report']!);
  await advanceState(page);
  await expect.poll(async () => (await spoken(page)).slice(read.length)).toEqual([t('say.fault', { alert: t('alert.facility_out_of_service', { facility: 'Eskalator 2, peron' }) })]);

  await button(page).click();
  await page.keyboard.press('Escape');
  await expect(root).not.toHaveAttribute('data-speech');
  await expect(panel(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
  await expect(button(page)).toBeFocused();

  // Without announcements it ends with the last word.
  await button(page).click();
  await panel(page).getByRole('switch', { name: words.announce }).click();
  await page.keyboard.press('Escape');
  const until = (await spoken(page)).length;
  await listen(page);
  await expect(root).not.toHaveAttribute('data-speech');
  expect((await spoken(page)).slice(until)).toContain('Peringatan aktif');
});

test('"Bacakan" reads a fault that begins while it reads, in its place', async ({ page }) => {
  const [trains, facilities, alerts] = [id['text.trains']!, id['text.facilities']!, id['text.alerts']!];
  await fakeVoice(page, trains);
  await prefer(page, 'view=text&announce=off');
  const before = snapshotAt('07:03:00');
  await serveStates(page, [before, withOutages(before, [facilityOutage('ESC-P2', 'critical', 1)])]);
  await gotoViewer(page);
  await expect(page.locator('#station-summary')).toContainText('WIB');
  await listen(page);
  const heard = async () => (await spoken(page)).filter((piece) => piece === trains).length;
  await expect.poll(heard).toBe(1);
  await advanceState(page);
  await expect(page.getByRole('heading', { name: alerts }).locator('+ ul')).toBeVisible();
  // After an hour without a sound the piece counts as dropped and is said once more.
  await expect.poll(heard).toBe(2);
  await page.evaluate(() => (window as unknown as { finish(): void }).finish());
  await expect(page.locator('html')).not.toHaveAttribute('data-speech');
  const read = await spoken(page);
  const alert = t('alert.facility_out_of_service', { facility: 'Eskalator 2, peron' });
  expect(read.slice(read.indexOf(facilities))).toEqual([facilities, 'Eskalator 2, peron', alerts, t('text.alert', { severity: id['alert.severity.critical']!, alert, t: '07.16' })]);
});

test('the panel has room under its button at every width, also when the header takes a second row', async ({ page }) => {
  await fakeVoice(page);
  await prefer(page, 'view=text');
  await serveFixture(page, [snapshotAt('07:06:00')]);
  await gotoViewer(page);
  // The longest mode there is; this recording has a shorter one.
  await page.locator('.header-tools .mode-chip').evaluate((el, label) => {
    el.setAttribute('data-mode', 'peak');
    el.querySelector('.mode-label')!.textContent = label;
  }, id['mode.peak']!);
  const box = (selector: string) => page.locator(selector).evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect);
  for (const look of ['', 'read=easy', 'read=easy&text=larger']) {
    await page.evaluate((prefs) => {
      const chosen = new URLSearchParams(prefs);
      for (const name of ['read', 'text']) (window as unknown as { sharePref(name: string, value: string): void }).sharePref(name, chosen.get(name) ?? '');
    }, look);
    for (const width of [320, 390, 599, 600, 640, 760, 900, 1280]) {
      await page.setViewportSize({ width, height: 640 });
      await button(page).click();
      const at = `${width} px, ${look}`;
      const [header, menu, bar] = [await box('.header'), await box('.a11y-menu'), await box('.disclaimer-bar')];
      expect(menu.left, at).toBeGreaterThanOrEqual(0);
      expect(menu.right, at).toBeLessThanOrEqual(width);
      expect(menu.width, at).toBeGreaterThan(300);
      expect(menu.bottom, at).toBeLessThanOrEqual(bar.top);
      expect(menu.top, `${at}: under the header`).toBeGreaterThanOrEqual(header.bottom - 12);
      if (width >= 600 && !look.includes('text')) expect(bar.height, `${at}: the disclaimer keeps one line`).toBe(32);
      if (width < 600) {
        const [own, toggle] = [await box('.a11y-button'), await box('.header-toggle')];
        expect([own.top, own.height, own.width], `${at}: beside the menu button, for a finger`).toEqual([toggle.top, 44, 44]);
        expect(own.right, at).toBeLessThanOrEqual(toggle.left);
        expect(toggle.right, at).toBeLessThanOrEqual(width);
      }
      await page.keyboard.press('Escape');
    }
  }
  // A menu that is higher than a low window scrolls in what is left of it.
  await page.setViewportSize({ width: 640, height: 360 });
  await page.locator('.theme-button').click();
  const [menu, bar] = [await box('.menu'), await box('.disclaimer-bar')];
  expect(menu.bottom).toBeLessThanOrEqual(bar.top);
  await page.keyboard.press('End');
  await expect(page.getByRole('menuitemradio').last()).toBeInViewport({ ratio: 0.99 });
});

test('the note beside the camera tools keeps its words with "Mudah dibaca" and the largest text', async ({ page }) => {
  await prefer(page, 'read=easy&text=larger');
  await installDrawSwitch(page, false);
  await openViewer(page);
  const note = page.locator('.cam-note');
  for (const [width, height] of [[1280, 800], [640, 360], [320, 640]] as const) {
    await page.setViewportSize({ width, height });
    // It goes by itself after three seconds, so everything is asked at once: its words, how far they stand out, and whether all of it is in the window.
    await expect(async () => {
      await page.keyboard.press('i');
      const seen = await note.evaluate((el) => {
        const { left, top, right, bottom } = el.getBoundingClientRect();
        return [el.textContent, el.scrollWidth - el.clientWidth, left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight];
      });
      expect(seen, `${width}x${height}`).toEqual([id['camera.to_incident.none'], 0, true]);
    }).toPass({ timeout: 15_000 });
  }
});

for (const prefs of ['theme=light', 'theme=dark', 'theme=light&contrast=more', 'theme=dark&contrast=more', 'read=easy&text=larger']) {
  test(`axe finds nothing in the text view with the panel open: ${prefs}`, async ({ page }) => {
    await fakeVoice(page);
    await prefer(page, `view=text&${prefs}`);
    await serveFixture(page, [snapshotAt('07:06:00')]);
    await gotoViewer(page);
    await button(page).click();
    await expect(panel(page)).toBeVisible();
    await expectNoViolations(page);
  });
}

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

  await fakeVoice(page);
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
  await button(page).click();
  const inPanel = panel(page).getByRole('button');
  await expect(inPanel, 'to close it, to have the page read, and to take all back').toHaveCount(3);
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

test('announcements, also those of "Bacakan": silent during the tour, then the outage, then the next train', async ({ page }) => {
  await fakeVoice(page);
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
  await listen(page);
  await expect(page.locator('html')).toHaveAttribute('data-speech', 'waiting');
  const read = await spoken(page);
  expect(read[0], 'the words beside the picture').toBe('Stasiun Bundaran HI dalam teks');
  await page.getByRole('button', { name: id['help.title']! }).click();
  await page.getByRole('button', { name: id['tour.open']! }).click();
  await expect(page.locator('.tour')).toBeVisible();
  start();
  await expect(page.locator('.toast')).toHaveCount(1, { timeout: 30_000 });
  await page.waitForTimeout(1500);
  expect(await said(), 'nothing while the tour is open').toEqual([]);
  expect(await spoken(page)).toEqual(read);
  // Escape would stop "Bacakan" first.
  await page.getByRole('button', { name: id['tour.skip']! }).click();
  await expect(page.locator('.tour')).toHaveCount(0);
  const outage = t('say.fault', { alert: t('alert.facility_out_of_service', { facility: 'Eskalator 2, peron' }) });
  await expect.poll(async () => (await said()).slice(0, 2), { timeout: 40_000 }).toEqual([outage, t('say.arrived', { id: 'TS-13', track: 2 })]);
  expect((await spoken(page)).slice(read.length, read.length + 2)).toEqual(await said().then((all) => all.slice(0, 2)));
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

for (const lang of ['id', 'en'] as const) {
  test.describe(`a phone held sideways, ${lang}`, () => {
    test.use({ viewport: { width: 640, height: 360 }, hasTouch: true, isMobile: true });

    test('the largest text, also with "Mudah dibaca": header and strip keep to one row, so the four floors have room', async ({ page }) => {
      await prefer(page, `lang=${lang}&text=larger`);
      await installDrawSwitch(page, false);
      await serveFixture(page, [snapshotAt('07:06:00')]);
      await gotoViewer(page, { world: 1 });
      await waitScene(page);
      // The longest mode of a live simulation; this recording has a shorter one.
      await page.locator('.header .mode-label').evaluate((el, label) => void (el.textContent = label), catalog(lang)['mode.simulated']!.replace('{n}', '60'));
      const room = (least: number) =>
        page.evaluate((least) => {
          const [header, button, floors, strip] = ['.header', '.floor-switch > button', '.floor-switch', '.occupancy-strip'].map((selector) => document.querySelector(selector)!.getBoundingClientRect());
          return { header: header!.height, high: button!.height >= least, free: floors!.bottom <= strip!.top };
        }, least);
      for (const read of ['', 'easy']) {
        await page.evaluate((chosen) => (window as unknown as { sharePref(name: string, value: string): void }).sharePref('read', chosen), read);
        for (const [width, height, floor] of [[640, 360, 28], [667, 375, 28], [740, 360, 28], [780, 360, 28], [915, 412, 44], [932, 430, 44]] as const) {
          await page.setViewportSize({ width, height });
          await expect.poll(() => room(floor), `${width}x${height} ${read}`).toEqual({ header: 52, high: true, free: true });
        }
      }
    });
  });
}

for (const viewport of [{ width: 320, height: 640 }, { width: 360, height: 640 }, MOBILE_VIEWPORT, { width: 640, height: 360 }, { width: 640, height: 400 }, { width: 720, height: 780 }, { width: 1024, height: 768 }]) {
  const phone = viewport.width < 600;
  for (const lang of ['id', 'en'] as const) {
    test.describe(`${viewport.width}x${viewport.height} ${lang}`, () => {
      test.use({ viewport, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce' });

      test('larger text and "Mudah dibaca": nothing lies over anything else and nothing is cut, whatever is open', async ({ page }, testInfo) => {
        test.setTimeout(240_000);
        const says = catalog(lang);
        await prefer(page, `lang=${lang}`);
        await installDrawSwitch(page, false);
        await serveFixture(page, [snapshotAt('07:06:00')]);
        await gotoViewer(page, { world: 1 });
        await waitScene(page);
        // The longest word for a level of crowding; this recording does not get there.
        await page.locator('.sheet-kpis .status-badge > span').evaluateAll((labels, word) => {
          for (const label of labels) label.textContent = word;
        }, catalog('en')['crowd.crowded']!);
        const dock = page.locator(phone ? '.sheet-handle' : '.panel-tab');
        const press = (name: string) => page.getByRole('button', { name, exact: true }).click();
        /** On a phone these stand in the menu of the header. */
        const tool = async (selector: string) => {
          if (phone) await page.locator('.header-toggle').click();
          await page.locator(`${selector}:visible`).click();
        };
        const tab = (name: string) => page.locator('.station-panel').getByRole('tab', { name: says[`panel.tab.${name}`] }).click();
        const sheet = async (snap: string) => {
          while ((await page.locator('.bottom-sheet').getAttribute('data-snap')) !== snap) await dock.click();
        };
        const openTour = async () => {
          await press(says['help.title']!);
          await press(says['tour.open']!);
        };
        const states: [string, () => Promise<void>][] = [
          ['start', async () => {}],
          ['panel', () => page.locator('.a11y-button:visible').click()],
          ...(phone ? [['menu', () => page.locator('.header-toggle').click()] as [string, () => Promise<void>]] : []),
          ['alerts', () => tool('.bell')],
          ['theme', () => tool('.theme-button')],
          ['mode', () => page.locator('.mode-chip:visible').first().click()],
          ['views', () => press(says['camera.views']!)],
          ['help', () => press(says['help.title']!)],
          [
            'fault',
            async () => {
              await tool('.bell');
              await page.locator('.alerts-rows .btn-small').click();
              await expect(page.locator('.popup-anchor[data-placed]')).toHaveCount(1);
            },
          ],
          [
            'popup',
            async () => {
              await openTour();
              for (let step = 1; step < 4; step++) await page.locator('.tour-next').click();
              await expect(page.locator('.popup-anchor[data-placed]')).toHaveCount(1);
            },
          ],
          // Back to the street, where the credit of its map stands.
          ['tour', openTour],
          ['dock', () => dock.click()],
          ...(phone ? [['full', () => dock.click()] as [string, () => Promise<void>]] : []),
          ...['trains', 'facilities', 'incidents'].map((name): [string, () => Promise<void>] => [name, () => tab(name)]),
        ];
        // From its row in the pulled-up sheet, over which no place is free.
        if (phone)
          states.push([
            'row',
            async () => {
              await sheet('full');
              await tab('trains');
              await page.locator('.train-row').first().click();
              await expect(page.locator('.popup-anchor[data-placed]')).toHaveCount(1);
            },
          ]);
        // What a small window has no room for at the normal size either is not the larger text's doing.
        const before = new Map<string, string[]>();
        for (const [text, read] of [['', ''], ['large', ''], ['larger', ''], ['', 'easy'], ['larger', 'easy']]) {
          await page.evaluate(
            (chosen) => {
              for (const [name, value] of chosen) (window as unknown as { sharePref(name: string, value: string): void }).sharePref(name!, value!);
            },
            [['text', text], ['read', read]],
          );
          const look = [text, read].filter(Boolean).join('-');
          await expect(page.locator('.toast')).toHaveCount(1);
          for (const [what, open] of states) {
            await open();
            // Also without motion a part gets to its place only with the next frame.
            await page.evaluate(async () => void (await Promise.allSettled(document.getAnimations().map((a) => a.finished))));
            await page.screenshot({ path: testInfo.outputPath(`${look || 'normal'}-${what}.png`) });
            if (look) await expect.soft.poll(async () => (await crowded(page)).filter((c) => !before.get(what)!.includes(c)), { message: `${look}, ${what}` }).toEqual([]);
            else before.set(what, await crowded(page));
            await expect.soft(page.getByText(lang === 'id' ? DISCLAIMER_ID : DISCLAIMER_EN)).toBeInViewport({ ratio: 1 });
            if (what === 'start') await expect.soft(page.getByRole('link', { name: CREDIT })).toBeInViewport({ ratio: 1 });
            if (what === 'start') await expect.soft.poll(() => coveredTools(page), `${look}: every tool of the camera is free`).toEqual([]);
            if (what === 'full') await expect.soft(page.getByRole('link', { name: CREDIT }), 'covered with the scene, so it goes with it').toHaveCount(0);
            if (look || !phone) await expect.soft.poll(() => cutMessages(page), `${look}, ${what}: a message keeps its first words`).toEqual([]);
            if (look && (phone ? ['dock', 'full'] : ['facilities']).includes(what)) {
              await page.locator('.station-panel').hover();
              await page.mouse.wheel(0, 5000);
              await expect.soft(page.locator('.panel-body .panel-row').last(), `${look}, ${what}: the end of the list can be reached`).toBeInViewport({ ratio: 1 });
            }
            await page.keyboard.press('Escape');
            await page.keyboard.press('Escape');
          }
          await tab('station');
          // Half, full, and down again; the panel folds at once.
          if (!phone) await page.locator('.panel-collapse').click();
          else {
            await sheet('peek');
            await openTour();
            await page.keyboard.press('Escape');
            for (const height of [700, 740, 780]) {
              await page.setViewportSize({ width: viewport.width, height });
              await expect.soft.poll(async () => (await crowded(page)).filter((c) => c.includes('.bottom-sheet')), `${look}, ${height} px: the sheet at rest leaves the tools free`).toEqual([]);
            }
            await page.setViewportSize(viewport);
          }
        }
      });
    });
  }
}
