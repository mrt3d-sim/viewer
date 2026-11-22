import { afterEach, describe, expect, it } from 'vitest';
import { CLICK_SLOP_PX, isDragRelease, trackPointerTravel } from './clickGuard';

let el: HTMLElement;
let stop: () => void;

function setup(): void {
  el = document.body.appendChild(document.createElement('div'));
  stop = trackPointerTravel(el);
}

function pointer(type: string, x: number, y = 0, to: EventTarget = el): void {
  to.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }));
}

afterEach(() => {
  stop();
  el.remove();
});

describe('clickGuard', () => {
  it('lets a click with pointer jitter through', () => {
    setup();
    pointer('pointerdown', 100);
    pointer('pointermove', 100 + CLICK_SLOP_PX);
    expect(isDragRelease()).toBe(false);
  });

  it('flags a drag, also one that returns to its start or leaves the element', () => {
    setup();
    pointer('pointerdown', 100);
    pointer('pointermove', 180, 20, window);
    pointer('pointermove', 100, 0, window);
    pointer('pointerup', 100);
    expect(isDragRelease()).toBe(true);
  });

  it('resets on the next press', () => {
    setup();
    pointer('pointerdown', 100);
    pointer('pointermove', 180);
    pointer('pointerup', 180);
    pointer('pointerdown', 50);
    expect(isDragRelease()).toBe(false);
  });

  it('ignores movement without a press', () => {
    setup();
    pointer('pointerdown', 10);
    pointer('pointerup', 10);
    pointer('pointermove', 300);
    expect(isDragRelease()).toBe(false);
  });
});
