import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PerspectiveCamera, Vector3 } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CameraHandle } from '../camera/CameraRig';
import { I18nProvider } from '../i18n/I18nProvider';
import id from '../i18n/id.json';
import { lightMinute } from '../scene/timeOfDay';
import { Cinema } from './Cinema';
import { cinemaPose, SHOT_S } from './shot';

const SIZE = { width: 1280, height: 800, left: 0, top: 0 };
let full: Element | null;

beforeEach(() => {
  full = null;
  // jsdom has the element without its methods, and no full screen.
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
  });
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
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete document.documentElement.dataset['motion'];
});

function play(streets = true) {
  const lens = new PerspectiveCamera();
  let frame: Parameters<CameraHandle['lend']>[0] | null = null;
  const lend: CameraHandle['lend'] = (fn) => {
    frame = fn;
    return () => (frame = null);
  };
  const onEnd = vi.fn();
  const onKey = vi.fn();
  window.addEventListener('keydown', onKey);
  const ui = (on: boolean) => (
    <I18nProvider initialLang="id">
      <Cinema streets={on} lend={lend} onEnd={onEnd} />
    </I18nProvider>
  );
  const view = render(ui(streets));
  /** Draws the frame `seconds` after the page opened. */
  const at = (seconds: number): void => {
    vi.mocked(performance.now).mockReturnValue(1000 + seconds * 1000);
    act(() => frame!(lens, SIZE));
  };
  return { ...view, lens, at, onEnd, onKey, lent: () => frame !== null, show: () => view.rerender(ui(true)) };
}

describe('Cinema', () => {
  it('waits in the dark for the streets, plays, and ends after its last picture', () => {
    const { lens, at, onEnd, show } = play(false);
    at(0);
    at(5);
    expect(screen.getByRole('status')).toHaveTextContent(id['cinema.wait']);
    expect(lens.position.toArray(), 'it has not begun').toEqual(cinemaPose(0, false).eye);
    show();
    expect(screen.queryByRole('status')).toBeNull();
    at(7);
    at(7 + 14);
    const { eye, target } = cinemaPose(14, false);
    expect(lens.position.toArray()).toEqual(eye);
    expect(lens.getWorldDirection(new Vector3()).distanceTo(new Vector3(...target).sub(lens.position).normalize())).toBeLessThan(1e-6);
    expect(lightMinute('07:00:00')).toBe(17 * 60 + 56);
    at(7 + SHOT_S - 0.1);
    expect(onEnd).not.toHaveBeenCalled();
    at(7 + SHOT_S);
    expect(onEnd).toHaveBeenCalled();
  });

  it('shows its angle between the bars, whatever the canvas has above and below', () => {
    const { lens, at } = play();
    const box = { left: 100, top: 90, width: 1080, height: 450 } as DOMRect;
    vi.spyOn(document.querySelector('.cinema-picture')!, 'getBoundingClientRect').mockReturnValue(box);
    at(0);
    const { fov } = cinemaPose(0, false);
    lens.updateMatrixWorld();
    // The height on the screen of what lies half the angle over the middle of the view, one metre ahead.
    const pixel = (up: number): number => (0.5 - new Vector3(0, up, -1).applyMatrix4(lens.projectionMatrix).y / 2) * SIZE.height;
    expect(pixel(0)).toBeCloseTo(box.top + box.height / 2);
    expect(pixel(Math.tan((fov * Math.PI) / 360))).toBeCloseTo(box.top);
  });

  it('an upright picture has a wider angle', () => {
    const { lens, at } = play();
    vi.spyOn(document.querySelector('.cinema-picture')!, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 640, height: 800 } as DOMRect);
    at(0);
    expect(lens.fov).toBeCloseTo(44);
  });

  it('gives camera and light back when it goes', () => {
    const { at, lent, unmount } = play();
    at(3);
    expect(lent()).toBe(true);
    unmount();
    expect(lent()).toBe(false);
    expect(lightMinute('07:00:00')).toBe(420);
  });

  it('a click anywhere ends it, and so does its button, which has the focus', () => {
    const { onEnd } = play();
    const exit = screen.getByRole('button', { name: id['cinema.exit'] });
    expect(exit).toHaveFocus();
    fireEvent.click(exit);
    expect(onEnd).toHaveBeenCalledTimes(1);
    fireEvent.click(document.querySelector('.cinema-picture')!);
    expect(onEnd).toHaveBeenCalledTimes(2);
  });

  it('Esc ends it; no key reaches the page behind it', () => {
    const { onEnd, onKey } = play();
    const dialog = screen.getByRole('dialog', { name: id['cinema.title'] }) as HTMLDialogElement;
    expect(dialog).toHaveAccessibleDescription(id['cinema.about']);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    fireEvent.keyDown(dialog, { key: '1' });
    expect(onKey).not.toHaveBeenCalled();
    // The browser's part.
    dialog.close();
    fireEvent(dialog, new Event('close'));
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('goes on in full screen and ends with it', async () => {
    const { onEnd, unmount } = play();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: id['cinema.full'] })));
    expect(full).toBe(document.documentElement);
    expect(onEnd).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: id['cinema.full'] }), 'nothing more to offer').toBeNull();
    expect(screen.getByRole('button', { name: id['cinema.exit'] })).toHaveFocus();
    full = null;
    fireEvent(document, new Event('fullscreenchange'));
    expect(onEnd).toHaveBeenCalledTimes(1);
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
    const { onEnd } = play();
    expect(onEnd).not.toHaveBeenCalled();
    await act(async () => void (document.documentElement.dataset['motion'] = 'less'));
    expect(onEnd).toHaveBeenCalled();
  });

  it('has the disclaimer and the credit of the map', () => {
    play();
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent(id['disclaimer.id']);
    expect(screen.getByRole('link', { name: id['world.credit'] })).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright');
  });
});
