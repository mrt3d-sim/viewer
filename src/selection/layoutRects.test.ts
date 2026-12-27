import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { readLayout, useLayoutRects } from './Popups';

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
  it('reads the strip and the settled toasts as places for popups to keep off', () => {
    box('popup-layer', { left: 0, top: 0, width: 720, height: 780 });
    box('header', { left: 0, top: 0, width: 720, height: 105 });
    box('disclaimer-bar', { left: 0, top: 716, width: 720, height: 48 });
    box('occupancy-strip', { left: 68, top: 600, width: 500, height: 104 });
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
    // One without room is in the second column, out of sight.
    const waits = document.createElement('div');
    waits.className = 'toast';
    Object.defineProperties(waits, { offsetLeft: { value: 368 }, offsetTop: { value: 0 }, offsetWidth: { value: 360 }, offsetHeight: { value: 64 } });
    stack.appendChild(waits);
    const canvas = box('scene', { left: 0, top: 0, width: 720, height: 780 });

    const layout = readLayout(canvas);
    expect(layout.hudTop?.bottom).toBe(105);
    expect(layout.chip).toEqual({ left: 0, top: 716, right: 720, bottom: 764 });
    expect(layout.labels).toEqual({ left: 68, top: 600, right: 568, bottom: 704 });
    expect(layout.prefer).toEqual([{ left: 344, top: 193, right: 704, bottom: 257 }]);
  });

  it('reads the bar, the guided tour card and the map credit while they are there', () => {
    const canvas = box('scene', { left: 0, top: 0, width: 1280, height: 800 });
    expect(readLayout(canvas)).toMatchObject({ bar: null, tour: null, credit: null });
    box('replay-bar', { left: 68, top: 64, width: 380, height: 38 });
    expect(readLayout(canvas).bar).toEqual({ left: 68, top: 64, right: 448, bottom: 102 });
    box('tour', { left: 62, top: 64, width: 400, height: 200 });
    expect(readLayout(canvas).tour).toEqual({ left: 62, top: 64, right: 462, bottom: 264 });
    box('world-credit', { left: 1037, top: 618, width: 179, height: 24 });
    expect(readLayout(canvas).credit).toEqual({ left: 1037, top: 618, right: 1216, bottom: 642 });
  });

  it('lets a popup lie on the station panel rather than on the card of the guided tour', () => {
    const canvas = box('scene', { left: 0, top: 0, width: 640, height: 400 });
    box('station-panel', { left: 588, top: 64, width: 40, height: 292 });
    const panel = { left: 588, top: 64, right: 628, bottom: 356 };
    expect(readLayout(canvas)).toMatchObject({ panel, prefer: [] });
    box('tour', { left: 62, top: 64, width: 264, height: 244 });
    expect(readLayout(canvas)).toMatchObject({ panel: null, prefer: [panel] });
  });
});

describe('useLayoutRects', () => {
  // On a phone nothing else changes its size with the credit.
  it('reads again when the map credit comes and goes', async () => {
    box('popup-layer', { left: 0, top: 0, width: 375, height: 553 });
    const canvas = box('scene', { left: 0, top: 0, width: 375, height: 553 });
    const { result } = renderHook(() => useLayoutRects({ domElement: canvas }));
    expect(result.current.current).toMatchObject({ credit: null });
    const credit = box('world-credit', { left: 116, top: 64, width: 120, height: 24 });
    await waitFor(() => expect(result.current.current).toMatchObject({ credit: { left: 116, top: 64, right: 236, bottom: 88 } }));
    credit.remove();
    await waitFor(() => expect(result.current.current).toMatchObject({ credit: null }));
  });
});
