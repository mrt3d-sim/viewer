import { describe, expect, it } from 'vitest';
import { leaderEnd, placePopup, type Rect } from './placement';

const overlaps = (a: Rect, b: Rect) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

const viewport = { width: 1280, height: 800 };
const size = { width: 280, height: 220 };
const chip: Rect = { left: 800, top: 740, right: 1264, bottom: 784 };

describe('placePopup', () => {
  it('sits up and to the right of the anchor when there is room', () => {
    const r = placePopup({ anchor: { x: 300, y: 500 }, size, viewport, topInset: 51, avoid: [chip] });
    expect(r.left).toBe(324);
    expect(r.bottom).toBe(476);
  });

  it('never goes under the sign band', () => {
    const r = placePopup({ anchor: { x: 300, y: 60 }, size, viewport, topInset: 51, avoid: [chip] });
    expect(r.top).toBeGreaterThanOrEqual(51);
  });

  it('never overlaps the disclaimer chip', () => {
    for (const anchor of [
      { x: 1000, y: 780 },
      { x: 1270, y: 790 },
      { x: 700, y: 760 },
      { x: 900, y: 1000 },
    ]) {
      const r = placePopup({ anchor, size, viewport, topInset: 51, avoid: [chip] });
      expect(overlaps(r, chip), JSON.stringify(anchor)).toBe(false);
      expect(r.left).toBeGreaterThanOrEqual(0);
      expect(r.right).toBeLessThanOrEqual(viewport.width);
      expect(r.top).toBeGreaterThanOrEqual(51);
      expect(r.bottom).toBeLessThanOrEqual(viewport.height);
    }
  });

  it('flips left of the anchor near the right edge', () => {
    const r = placePopup({ anchor: { x: 1200, y: 400 }, size, viewport, topInset: 51, avoid: [] });
    expect(r.right).toBe(1176);
  });
});

describe('leaderEnd', () => {
  it('ends at the nearest point of the popup box', () => {
    const r: Rect = { left: 324, top: 256, right: 604, bottom: 476 };
    expect(leaderEnd({ x: 300, y: 500 }, r)).toEqual({ x: 324, y: 476 });
    expect(leaderEnd({ x: 400, y: 300 }, r)).toEqual({ x: 400, y: 300 });
  });
});
