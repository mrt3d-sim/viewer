import { afterEach, describe, expect, it } from 'vitest';
import { readLayout } from './Popups';

const made: HTMLElement[] = [];
afterEach(() => {
  while (made.length) made.pop()?.remove();
});

function box(className: string, rect: { left: number; top: number; width: number; height: number }, parent: HTMLElement = document.body) {
  const el = document.createElement(className === 'toast-stack' ? 'section' : 'div');
  el.className = className;
  el.getBoundingClientRect = () =>
    ({ ...rect, x: rect.left, y: rect.top, right: rect.left + rect.width, bottom: rect.top + rect.height, toJSON() {} }) as DOMRect;
  parent.appendChild(el);
  if (parent === document.body) made.push(el);
  return el;
}

describe('readLayout', () => {
  it('reads the camera presets and the settled toasts as places for popups to keep off', () => {
    box('popup-layer', { left: 0, top: 0, width: 720, height: 780 });
    box('hud-top', { left: 0, top: 0, width: 720, height: 105 });
    box('disclaimer-chip', { left: 267, top: 716, width: 437, height: 48 });
    box('hud-bottom-left', { left: 16, top: 662, width: 259, height: 46 });
    const stack = box('toast-stack', { left: 344, top: 121, width: 360, height: 580 });
    const toast = document.createElement('div');
    toast.className = 'toast';
    Object.defineProperties(toast, {
      offsetLeft: { value: 0 },
      offsetTop: { value: 72 },
      offsetWidth: { value: 360 },
      offsetHeight: { value: 64 },
    });
    stack.appendChild(toast);
    const canvas = box('scene', { left: 0, top: 0, width: 720, height: 780 });

    const layout = readLayout(canvas);
    expect(layout.hudTop?.bottom).toBe(105);
    expect(layout.chip).toEqual({ left: 267, top: 716, right: 704, bottom: 764 });
    expect(layout.prefer).toEqual(
      expect.arrayContaining([
        { left: 16, top: 662, right: 275, bottom: 708 },
        { left: 344, top: 193, right: 704, bottom: 257 },
      ]),
    );
  });
});
