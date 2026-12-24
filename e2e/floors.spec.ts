import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import type { DirectionalLight, Scene } from 'three';
import { isPortrait } from '../src/camera/fov';
import { presetPose, PRESETS, START_VIEW, type PresetId } from '../src/camera/presets';
import { FACILITY_BOXES, type Vec3 } from '../src/scene/layout';
import {
  cameraEye,
  clickScene,
  expect,
  facilityOutage,
  gotoViewer,
  MOBILE_VIEWPORT,
  popup,
  project,
  screenPoint,
  SELECTED,
  serveFixture,
  setLang,
  settleViewOffset,
  snapshotAt,
  test,
  waitLandedOn,
  waitScene,
  withOutages,
  type Target,
} from './helpers';

/** VIEW-21: the floors, as on the map of a shopping centre, each with the view the switch flies to. */
const FLOOR_VIEW = { street: 'floor-street', concourse: 'floor-concourse', platform: 'floor-platform', all: 'overview' } as const satisfies Record<string, PresetId>;
type Floor = keyof typeof FLOOR_VIEW;

const NOW = snapshotAt('07:06:00');
const TRAIN: Target = { kind: 'train', id: NOW.trains.find((t) => t.state === 'boarding')!.id };
/** On its roof, on track 1: from the view of the concourse, the edge of that floor lies in front of it. */
const ROOF: Vec3 = [-8, 2.4, -6.6];
const GATES: Target = { kind: 'facility', id: 'GATE-1' };

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });

async function open(page: Page, query: Record<string, string> = {}): Promise<void> {
  await serveFixture(page, [NOW]);
  await gotoViewer(page, query);
  await waitScene(page);
}

const radio = (page: Page, floor: Floor): Locator => page.locator(`[role=radio][data-floor="${floor}"]`);

/** The floor is the one marked, the one announced, and the camera is at the view. */
async function expectFloor(page: Page, floor: Floor, view: PresetId = FLOOR_VIEW[floor]): Promise<void> {
  const { width, height } = page.viewportSize()!;
  await expect.poll(() => cameraEye(page), { message: `the ${view} view` }).toEqual(presetPose(view, isPortrait(width, height)).eye);
  await expect(page.locator('.floor-switch [aria-checked="true"]')).toHaveAttribute('data-floor', floor);
}

const key = (t: Target) => (t.kind === 'platform' ? '' : `${t.kind}:${t.id}`);

test('mouse: each floor has its view, and only what is on it can be picked', async ({ page }) => {
  await open(page);
  await expectFloor(page, 'street', START_VIEW);

  await radio(page, 'concourse').click();
  await expectFloor(page, 'concourse');
  expect(await project(page, TRAIN), 'the train is not on this floor').toBeNull();
  await settleViewOffset(page);
  await clickScene(page, screenPoint(page, PRESETS['floor-concourse'], ROOF));
  await expect(page.locator(SELECTED), 'a train under the concourse').toHaveCount(0);
  await clickScene(page, (await project(page, GATES))!);
  await expect(popup(page, key(GATES))).toBeVisible();
  await expect(popup(page, key(GATES))).not.toHaveAttribute('data-detached');

  await radio(page, 'platform').click();
  await expectFloor(page, 'platform');
  await expect(popup(page, key(GATES)), 'its place is not on this floor').toHaveAttribute('data-detached');
  await page.keyboard.press('Escape');
  await expect(page.locator(SELECTED)).toHaveCount(0);
  await clickScene(page, screenPoint(page, PRESETS['floor-platform'], FACILITY_BOXES['GATE-1'].centre));
  await expect(popup(page, key(GATES)), 'gates over the platform').toHaveCount(0);
  await page.keyboard.press('Escape');
  await clickScene(page, screenPoint(page, PRESETS['floor-platform'], ROOF));
  await expect(popup(page, key(TRAIN))).toBeVisible();

  await radio(page, 'all').click();
  await expectFloor(page, 'all');
  await radio(page, 'street').click();
  await expectFloor(page, 'street');
  await expect.poll(() => page.evaluate(() => window.__viewer!.streetShown())).toBe(true);
});

test('people and things throw shadows on their own floor, and none through it', async ({ page }) => {
  await open(page);
  const casts = () => page.evaluate(() => ([[-155, 19, -22], [0, 9, 0], [0, 1, 0]] as const).map((at) => window.__viewer!.casts([...at])));
  await expect.poll(casts, { message: 'the sun at Entrance A' }).toEqual([true, false, false]);
  for (const [floor, thrown] of [['platform', [false, false, true]], ['concourse', [false, true, false]], ['all', [false, false, true]]] as const) {
    await radio(page, floor).click();
    await expect.poll(casts, { message: floor }).toEqual(thrown);
  }
  // Outside the shadow the sun shines through the ground; D and E lie too far from A and B for theirs.
  for (const [view, at] of [['ent-d', [-58.6, 10, 21.7]], ['ent-e', [-20.3, 12, 22]]] as const) {
    await page.evaluate((id) => window.__viewer!.preset(id), view);
    await expect.poll(() => page.evaluate((place) => window.__viewer!.casts([...place]), at), { message: view }).toBe(true);
  }
});

test('the shadows are kept while nothing that throws one changes', async ({ page }) => {
  // three.js shows each scene to its developer tools, and a light works out the matrices of its shadow each time it draws one.
  await page.addInitScript(() => {
    const scenes: unknown[] = [];
    const tools = new EventTarget();
    tools.addEventListener('observe', (e) => scenes.push((e as CustomEvent).detail));
    Object.assign(window, { __THREE_DEVTOOLS__: tools, __scenes: scenes });
  });
  await open(page);
  const drawnIn = (frames: number) =>
    page.evaluate(async (n) => {
      const scenes = (window as unknown as { __scenes: Scene[] }).__scenes.filter((s) => s.isScene);
      const { shadow } = scenes.map((s) => s.getObjectByProperty('isDirectionalLight', true) as DirectionalLight).find(Boolean)!;
      const own = shadow.updateMatrices;
      let drawn = 0;
      shadow.updateMatrices = (...light) => {
        drawn++;
        own.apply(shadow, light);
      };
      for (let i = 0; i < n; i++) await new Promise(requestAnimationFrame);
      shadow.updateMatrices = own;
      return drawn;
    }, frames);
  // Once in a simulated minute the sun moves on.
  await expect.poll(() => drawnIn(20), { message: 'nothing moves at Entrance A' }).toBeLessThan(2);
});

test('the floor stays while the camera moves, and a click on it goes back to its view', async ({ page }) => {
  await open(page, { floor: 'platform' });
  await expectFloor(page, 'platform');
  await page.mouse.move(700, 450);
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, 200);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(820, 420, { steps: 6 });
  await page.mouse.up({ button: 'right' });
  await expect.poll(() => cameraEye(page)).not.toEqual(presetPose('floor-platform', false).eye);
  await expect(radio(page, 'platform')).toHaveAttribute('aria-checked', 'true');
  await radio(page, 'platform').click();
  await expectFloor(page, 'platform');
  // A view inside the station brings its floor.
  await page.keyboard.press('2');
  await expect(radio(page, 'concourse')).toHaveAttribute('aria-checked', 'true');
});

test('keyboard: arrows on the switch, Page Up and Page Down from anywhere', async ({ page }) => {
  await open(page);
  await page.keyboard.press('PageDown');
  await expectFloor(page, 'concourse');
  await page.keyboard.press('PageDown');
  await expectFloor(page, 'platform');
  await page.keyboard.press('PageDown');
  await expectFloor(page, 'platform');
  await expect(page.locator('.floor-switch + [role=status]')).toHaveText('Lantai: Peron');

  const group = page.getByRole('radiogroup', { name: 'Lantai' });
  await expect(group.locator('[tabindex="0"]')).toHaveCount(1);
  await group.locator('[tabindex="0"]').focus();
  await page.keyboard.press('ArrowUp');
  await expect(radio(page, 'concourse')).toBeFocused();
  await expect(radio(page, 'concourse')).toHaveCSS('outline-style', 'solid');
  await expectFloor(page, 'concourse');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(radio(page, 'all')).toBeFocused();
  await expectFloor(page, 'all');
});

test.describe('390x844', () => {
  test.use({ viewport: MOBILE_VIEWPORT, hasTouch: true, isMobile: true });

  test('touch: the floors are finger-sized, clear of the rest, and remembered in this tab', async ({ page }) => {
    await open(page);
    await expectFloor(page, 'street', START_VIEW);
    for (const floor of await page.getByRole('radio').all()) expect((await floor.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    for (const floor of ['platform', 'all', 'street', 'concourse'] as const) {
      await radio(page, floor).tap();
      await expectFloor(page, floor);
      expect(await covers(page)).toEqual([]);
    }
    await page.reload();
    await waitScene(page);
    await expectFloor(page, 'concourse');
    const at = (await project(page, GATES))!;
    await page.touchscreen.tap(at.x, at.y);
    await expect(popup(page, key(GATES))).toBeVisible();
    // The full sheet covers the scene, and the switch goes with it.
    await page.locator('.sheet-handle').click();
    await page.locator('.sheet-handle').click();
    await expect(page.locator('.bottom-sheet')).toHaveAttribute('data-snap', 'full');
    await expect(page.locator('.floor-switch')).toBeHidden();
  });
});

/** The floor in view is drawn at the switch: nothing of the page may touch it. */
function covers(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const own = document.querySelector('.floor-switch')!.getBoundingClientRect();
    if (own.width === 0) return [];
    return ['.header', '.toast', '.popup-box', '.occupancy-strip', '.station-panel', '.bottom-sheet', '.camera-toolbar', '.disclaimer-bar', '.tour'].filter((selector) =>
      Array.from(document.querySelectorAll(selector)).some((el) => {
        const r = el.getBoundingClientRect();
        const shown = r.width > 0 && getComputedStyle(el).visibility === 'visible';
        return shown && r.left < own.right && r.right > own.left && r.top < own.bottom && r.bottom > own.top;
      }),
    );
  });
}

for (const [width, height, phone] of [
  [360, 740, true],
  [390, 844, true],
  [844, 390, true],
  [720, 780, false],
  [1280, 800, false],
] as const) {
  test.describe(`${width}x${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: phone, isMobile: phone });

    test('an incident: the switch tells its floor, "Lihat" goes there, and nothing covers anything', async ({ page }) => {
      await serveFixture(page, [withOutages(NOW, [facilityOutage('ESC-P2', 'warning', 1)])]);
      await gotoViewer(page, { floor: 'concourse' });
      await waitScene(page);
      await expect(radio(page, 'platform')).toHaveAccessibleName(/^Peron ?, ada gangguan$/);
      await expect(radio(page, 'street').locator('svg')).toHaveCount(0);
      const toast = page.locator('.toast');
      await expect(toast).toHaveCount(1);
      expect(await covers(page)).toEqual([]);
      await toast.getByRole('button', { name: 'Lihat' }).click();
      await expectFloor(page, 'platform', 'incident');
      const card = popup(page, 'facility:ESC-P2');
      await expect(card).toHaveAttribute('data-placed', 'true');
      await expect.poll(() => covers(page)).toEqual([]);
      await expect
        .poll(() =>
          page.evaluate(() => {
            const [a, b] = ['.toast', '.popup-box'].map((s) => document.querySelector(s)!.getBoundingClientRect());
            return a!.left < b!.right && a!.right > b!.left && a!.top < b!.bottom && a!.bottom > b!.top;
          }),
        )
        .toBe(false);
      await page.keyboard.press('Escape');
      await expect(card).toHaveCount(0);
      await expect(page.locator('.floor-switch')).toBeVisible();
    });
  });
}

test('?floor= opens on a floor, over the one remembered; ?focus= wins; anything else is a normal start', async ({ page }) => {
  await open(page, { floor: 'platform' });
  await expectFloor(page, 'platform');
  await radio(page, 'concourse').click();
  await expectFloor(page, 'concourse');
  await open(page, { floor: 'platform' });
  await expectFloor(page, 'platform');
  await open(page);
  await expectFloor(page, 'concourse');
  await open(page, { floor: 'concourse', focus: 'ESC-P2' });
  await waitLandedOn(page, 'incident', 'ESC-P2');
  await expect(radio(page, 'platform')).toHaveAttribute('aria-checked', 'true');
  await page.evaluate(() => sessionStorage.setItem('floor', '<b>'));
  await open(page, { floor: 'basement' });
  await expectFloor(page, 'street', START_VIEW);
});

test('blocked storage: the switch works, only nothing is remembered', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'sessionStorage', {
      get: () => {
        throw new DOMException('blocked', 'SecurityError');
      },
    });
  });
  await open(page);
  await expectFloor(page, 'street', START_VIEW);
  await radio(page, 'platform').click();
  await expectFloor(page, 'platform');
});

test('a facility picked from the panel is shown on its floor', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('panel', 'open'));
  await open(page, { floor: 'platform' });
  await page.getByRole('tab', { name: /^Fasilitas/ }).click();
  await page.locator('.panel-row[data-target="facility:LFT-2"]').click();
  await expect(radio(page, 'concourse')).toHaveAttribute('aria-checked', 'true');
  await expect(popup(page, 'facility:LFT-2')).not.toHaveAttribute('data-detached');
});

test('the tour takes the switch along, and leaves it on the floor in view', async ({ page }) => {
  await open(page, { floor: 'platform' });
  await page.getByRole('button', { name: 'Bantuan' }).click();
  await page.getByRole('button', { name: 'Buka tur' }).click();
  for (const floor of ['street', 'platform', 'concourse', 'platform'] as const) {
    await expect(radio(page, floor)).toHaveAttribute('aria-checked', 'true');
    await page.locator('.tour-next').click();
  }
  await page.locator('.tour-skip').click();
  await expect(page.locator('.tour')).toHaveCount(0);
  const checked = page.locator('.floor-switch [aria-checked="true"]');
  await expect(checked).toHaveCount(1);
  const eye = await cameraEye(page);
  await page.waitForTimeout(500);
  expect(await cameraEye(page), 'the view stays').toEqual(eye);
  await page.keyboard.press('PageUp');
  await expect(checked).toHaveCount(1);
});

for (const theme of ['light', 'dark'] as const) {
  test(`${theme}: no accessibility faults, in English`, async ({ page }) => {
    await setLang(page, 'en');
    await page.addInitScript((t) => localStorage.setItem('theme', t), theme);
    await serveFixture(page, [withOutages(NOW, [facilityOutage('ESC-P2', 'warning', 1)])]);
    await gotoViewer(page, { floor: 'concourse' });
    await waitScene(page);
    await expect(radio(page, 'platform')).toHaveAccessibleName(/^Platform ?, has a fault$/);
    const { violations } = await new AxeBuilder({ page }).include('.floor-switch').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(violations).toEqual([]);
  });
}
