import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PerspectiveCamera, Vector3 } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CameraHandle, Loan } from '../camera/CameraRig';
import { fovFor } from '../camera/fov';
import { PRESETS, type CameraPose } from '../camera/presets';
import { I18nProvider } from '../i18n/I18nProvider';
import id from '../i18n/id.json';
import { setOutdoors } from '../scene/cutaway';
import { Cinema } from './Cinema';
import { cinemaPose, SHOT_S } from './shot';

const SIZE = { width: 1280, height: 800, left: 0, top: 0 };
const ENTRANCE = PRESETS['street-a'];
let full: Element | null;
const bars = vi.fn();

beforeEach(() => {
  full = null;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  // jsdom has the element without its methods, no full screen and no animations.
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
  });
  Object.assign(HTMLElement.prototype, { animate: bars });
  bars.mockClear();
  Object.defineProperties(document, {
    fullscreenEnabled: { configurable: true, value: true },
    fullscreenElement: { configurable: true, get: () => full },
    exitFullscreen: { configurable: true, value: vi.fn(async () => void (full = null)) },
  });
  document.documentElement.requestFullscreen = vi.fn(async () => {
    full = document.documentElement;
    fireEvent(document, new Event('fullscreenchange'));
  });
  vi.spyOn(performance, 'now').mockReturnValue(1000);
  // jsdom lays nothing out: a picture of 2.39:1 in the middle of the window.
  for (const [side, px] of Object.entries({ offsetLeft: 0, offsetTop: 132, offsetWidth: 1280, offsetHeight: 536 })) {
    Object.defineProperty(HTMLElement.prototype, side, { configurable: true, get: () => px });
  }
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  setOutdoors(false);
  delete document.documentElement.dataset['motion'];
});

interface Options {
  ready?: boolean;
  linked?: boolean;
  /** The view it goes back to, and whether that has the streets in the picture. */
  home?: CameraPose;
  outside?: boolean;
  /** Where the camera is; else at home. */
  start?: CameraPose;
  outdoors?: boolean;
}

function play({ ready = true, linked = false, home = ENTRANCE, outside = true, start = home, outdoors = outside }: Options = {}) {
  const lens = new PerspectiveCamera(50, SIZE.width / SIZE.height);
  lens.position.set(...start.eye);
  lens.lookAt(...start.target);
  lens.setViewOffset(SIZE.width, SIZE.height, 160, 0, SIZE.width, SIZE.height);
  lens.updateMatrixWorld();
  setOutdoors(outdoors);
  let frame: Parameters<CameraHandle['lend']>[0] | null = null;
  const loan = { home, outside, offset: vi.fn<Loan['offset']>(() => ({ x: 160, y: 0 })), streets: vi.fn<Loan['streets']>(), end: vi.fn<Loan['end']>(() => void (frame = null)) };
  const lend: CameraHandle['lend'] = (fn) => {
    frame = fn;
    return loan;
  };
  const [onBack, onEnd, onKey] = [vi.fn(), vi.fn(), vi.fn()];
  window.addEventListener('keydown', onKey);
  const ui = (on: boolean) => (
    <I18nProvider initialLang="id">
      <Cinema ready={on} linked={linked} lend={lend} onBack={onBack} onEnd={onEnd} />
    </I18nProvider>
  );
  const view = render(ui(ready));
  /** Draws the picture `seconds` after the page opened. */
  const at = (seconds: number, size = SIZE): void => {
    vi.mocked(performance.now).mockReturnValue(1000 + seconds * 1000);
    act(() => frame?.(lens, size));
  };
  const seen = () => ({ eye: lens.position.toArray(), lens: lens.projectionMatrix.toArray(), turn: lens.matrixWorld.toArray() });
  /** Somebody ended it early: a short fade, and the page is there at once. */
  const left = (): void => {
    expect(loan.end.mock.calls).toEqual([[300]]);
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onEnd).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(300));
    expect(onEnd).toHaveBeenCalledTimes(1);
  };
  return { ...view, lens, loan, at, seen, left, onBack, onEnd, onKey, show: () => view.rerender(ui(true)) };
}

describe('Cinema', () => {
  it('stays where it is until the streets have come, and says so between the bars', () => {
    const { at, seen, show, loan } = play({ ready: false });
    const before = seen();
    at(0);
    at(5);
    expect(screen.getByRole('status')).toHaveTextContent(id['cinema.wait']);
    expect(seen()).toEqual(before);
    show();
    expect(screen.queryByRole('status')).toBeNull();
    at(7);
    const close = (values: number[]) => values.map((v) => expect.closeTo(v, 5));
    expect(seen(), 'the first picture is the one from before').toEqual({ eye: close(before.eye), lens: close(before.lens), turn: close(before.turn) });
    at(8);
    expect(seen().eye).not.toEqual(before.eye);
    expect(loan.streets).not.toHaveBeenCalled();
  });

  it('from the street: one flight there, the shot, one flight back; the page comes with the bars, and at the end the camera is given back at once', () => {
    const { lens, loan, at, onBack, onEnd } = play();
    let last = lens.position.clone();
    let turn = lens.quaternion.clone();
    let back = 0;
    let t = 0;
    for (; onEnd.mock.calls.length === 0 && t < 60; t += 0.05) {
      at(t);
      expect(lens.position.distanceTo(last), `${t}`).toBeLessThan(4);
      expect(lens.quaternion.angleTo(turn), `${t}`).toBeLessThan(0.1);
      [last, turn] = [lens.position.clone(), lens.quaternion.clone()];
      if (onBack.mock.calls.length > 0) back ||= t;
    }
    expect(t).toBeGreaterThan(SHOT_S + 10);
    expect(t).toBeLessThan(SHOT_S + 14.1);
    expect(t - back).toBeCloseTo(1.5, 0);
    expect(last.distanceTo(new Vector3(...ENTRANCE.eye))).toBeLessThan(0.2);
    expect(loan.streets).not.toHaveBeenCalled();
    expect(loan.end.mock.calls).toEqual([[0]]);
    const whole = `translate(${(window.innerWidth - 1280) / 2}px, ${window.innerHeight / 2 - 400}px) scale(${window.innerWidth / 1280}, ${window.innerHeight / 536})`;
    expect(bars.mock.calls.map(([frames]) => (frames as { transform: string }[]).map((f) => f.transform))).toEqual([
      [whole, 'none'],
      ['none', whole],
    ]);
  });

  it('from a room: melts into the streets after 0.8 s, and back as long before the end; the picture that melts away keeps its pose', () => {
    const { lens, loan, at, onBack, onEnd } = play({ home: PRESETS.platform, outside: false });
    const home = new Vector3(...PRESETS.platform.eye);
    const melts: [number, boolean, number][] = [];
    let t = 0;
    for (; onEnd.mock.calls.length === 0 && t < 60; t += 0.05) {
      const before = lens.position.clone();
      const calls = loan.streets.mock.calls.length;
      at(t);
      if (loan.streets.mock.calls.length > calls) melts.push([t, loan.streets.mock.lastCall![0], lens.position.distanceTo(before)]);
    }
    expect(melts).toEqual([
      [expect.closeTo(0.8, 0), true, 0],
      [expect.closeTo(t - 0.8, 0), false, 0],
    ]);
    expect(lens.position.distanceTo(home)).toBeLessThan(0.2);
    expect(onBack, 'no names over streets that go again').not.toHaveBeenCalled();
  });

  it('from the middle of a flight: begins where the camera is, and comes back to the view that it was flying to', () => {
    const start: CameraPose = { eye: [-230, 40, 10], target: [-180, 20, -5] };
    const { lens, loan, at, onEnd } = play({ home: PRESETS.platform, outside: false, start, outdoors: true });
    at(0);
    expect(lens.position.toArray()).toEqual(start.eye.map((v) => expect.closeTo(v, 5)));
    for (let t = 0; onEnd.mock.calls.length === 0 && t < 60; t += 0.05) at(t);
    expect(loan.streets.mock.calls).toEqual([[false]]);
    expect(lens.position.distanceTo(new Vector3(...PRESETS.platform.eye))).toBeLessThan(0.2);
  });

  it('a phone turned in the middle: the shot of its new shape, and at the end the lens and the panel of the window as it is then', () => {
    const { lens, loan, at, onEnd } = play({ linked: true });
    at(0);
    at(10);
    const upright = { width: 800, height: 1280, left: 0, top: 0 };
    for (const [side, px] of Object.entries({ offsetTop: 140, offsetWidth: 800, offsetHeight: 1000 })) Object.defineProperty(document.querySelector('.cinema-picture')!, side, { value: px });
    loan.offset.mockReturnValue({ x: 0, y: 120 });
    at(14, upright);
    expect(lens.position.toArray()).toEqual(cinemaPose(14, true).eye);
    for (let t = 14; onEnd.mock.calls.length === 0 && t < 60; t += 0.05) at(t, upright);
    expect(lens.fov).toBeCloseTo(fovFor(800, 1280), 1);
    expect([lens.view!.offsetX, lens.view!.offsetY]).toEqual([expect.closeTo(0, 0), expect.closeTo(120, 0)]);
  });

  it.each([false, true])('a tab that was out of sight until it was over (linked %s): the last picture fades, and the page is there to take the focus back', (linked) => {
    const { at, left } = play({ linked });
    at(0);
    at(3);
    at(200);
    left();
  });

  it('by its link it begins with the shot, over the streets, and with its bars', () => {
    const { lens, loan, at } = play({ linked: true });
    at(0);
    expect(screen.getByRole('dialog'), 'the page is gone at once').toHaveAttribute('data-part', 'link');
    expect(loan.streets.mock.calls).toEqual([[true]]);
    at(14);
    const { eye, target } = cinemaPose(14, false);
    expect(lens.position.toArray()).toEqual(eye);
    expect(lens.getWorldDirection(new Vector3()).distanceTo(new Vector3(...target).sub(lens.position).normalize())).toBeLessThan(1e-6);
    expect(bars).not.toHaveBeenCalled();
  });

  it('shows its angle between the bars, whatever the canvas has above and below', () => {
    const { lens, at } = play({ linked: true });
    const box = { offsetLeft: 100, offsetTop: 90, offsetWidth: 1080, offsetHeight: 450 };
    for (const [side, px] of Object.entries(box)) Object.defineProperty(document.querySelector('.cinema-picture')!, side, { value: px });
    at(0);
    at(0.001);
    const { fov } = cinemaPose(0, false);
    lens.updateMatrixWorld();
    // The height on the screen of what lies half the angle over the middle of the view, one metre ahead.
    const pixel = (up: number): number => (0.5 - new Vector3(0, up, -1).applyMatrix4(lens.projectionMatrix).y / 2) * SIZE.height;
    expect(pixel(0)).toBeCloseTo(box.offsetTop + box.offsetHeight / 2);
    expect(pixel(Math.tan((fov * Math.PI) / 360))).toBeCloseTo(box.offsetTop, 0);
  });

  it('an upright picture has a wider angle', () => {
    const { lens, at } = play({ linked: true });
    for (const [side, px] of Object.entries({ offsetWidth: 640, offsetHeight: 800 })) Object.defineProperty(document.querySelector('.cinema-picture')!, side, { value: px });
    at(0);
    at(0.001);
    expect(lens.fov).toBeCloseTo(cinemaPose(0, true).fov, 2);
    expect(lens.fov).toBeGreaterThan(cinemaPose(0, false).fov + 5);
  });

  it('gives the camera back when it goes', () => {
    const { at, loan, unmount } = play();
    at(3);
    expect(loan.end).not.toHaveBeenCalled();
    unmount();
    expect(loan.end.mock.calls).toEqual([[300]]);
  });

  it('a click anywhere ends it, and so does its button, which has the focus', () => {
    const first = play();
    const exit = screen.getByRole('button', { name: id['cinema.exit'] });
    expect(exit).toHaveFocus();
    fireEvent.click(exit);
    // A second press while it fades changes nothing.
    fireEvent.click(exit);
    first.left();
    first.unmount();
    expect(first.loan.end).toHaveBeenCalledTimes(1);
    const second = play();
    fireEvent.click(document.querySelector('.cinema-picture')!);
    second.left();
  });

  it('Esc ends it; no key reaches the page behind it', () => {
    const { left, onKey } = play();
    const dialog = screen.getByRole('dialog', { name: id['cinema.title'] }) as HTMLDialogElement;
    expect(dialog).toHaveAccessibleDescription(id['cinema.about']);
    fireEvent.keyDown(dialog, { key: '1' });
    expect(fireEvent.keyDown(dialog, { key: 'Escape' }), 'the browser does not close it').toBe(false);
    expect(onKey).not.toHaveBeenCalled();
    left();
  });

  it('the back gesture of a phone ends it too', () => {
    const { left } = play();
    expect(fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))).toBe(false);
    left();
  });

  it('goes on in full screen and ends with it', async () => {
    const { onBack, left, unmount } = play();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: id['cinema.full'] })));
    expect(full).toBe(document.documentElement);
    expect(onBack).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: id['cinema.full'] }), 'nothing more to offer').toBeNull();
    expect(screen.getByRole('button', { name: id['cinema.exit'] })).toHaveFocus();
    full = null;
    fireEvent(document, new Event('fullscreenchange'));
    left();
    full = document.documentElement;
    unmount();
    expect(document.exitFullscreen).toHaveBeenCalled();
  });

  it('offers no full screen where the browser has none', () => {
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: undefined });
    play();
    expect(screen.queryByRole('button', { name: id['cinema.full'] })).toBeNull();
  });

  it('ends when less motion is asked for meanwhile', async () => {
    const { left } = play();
    await act(async () => void (document.documentElement.dataset['motion'] = 'less'));
    left();
  });

  it('has the disclaimer and the credit of the map', () => {
    play();
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent(id['disclaimer.id']);
    expect(screen.getByRole('link', { name: id['world.credit'] })).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright');
  });
});
