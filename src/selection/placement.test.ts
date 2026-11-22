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

describe('placePopup beside toasts and presets', () => {
  const narrow = { width: 720, height: 780 };
  const narrowChip: Rect = { left: 267, top: 716, right: 704, bottom: 764 };
  const presets: Rect = { left: 16, top: 662, right: 275, bottom: 708 };
  const toasts: Rect[] = [121, 193, 265].map((top) => ({ left: 344, top, right: 704, bottom: top + 64 }));
  const card = { width: 280, height: 212 };

  it('puts two popups clear of three toasts, the presets and each other at 720x780', () => {
    for (let x = 0; x <= 720; x += 40) {
      for (let y = 120; y <= 760; y += 40) {
        const placed: Rect[] = [];
        for (const anchor of [{ x, y }, { x: 720 - x, y }]) {
          const r = placePopup({
            anchor,
            size: card,
            viewport: narrow,
            topInset: 105,
            avoid: [narrowChip, ...placed],
            prefer: [...toasts, presets],
          });
          for (const o of [narrowChip, presets, ...toasts, ...placed]) {
            expect(overlaps(r, o), `${JSON.stringify(anchor)} over ${JSON.stringify(o)}`).toBe(false);
          }
          expect(r.left >= 0 && r.right <= narrow.width && r.top >= 105 && r.bottom <= narrow.height).toBe(true);
          placed.push(r);
        }
      }
    }
  });

  it('stays on its side of the window, off the target across from it', () => {
    const train = { x: 281, y: 373 };
    const escalator2 = { x: 548, y: 428 };
    const r = placePopup({
      anchor: train,
      size: card,
      viewport: narrow,
      topInset: 105,
      avoid: [narrowChip],
      prefer: [...toasts, presets],
    });
    const covers = (p: { x: number; y: number }) => p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom;
    expect(covers(escalator2), 'ESC-P2').toBe(false);
    expect(covers(train), 'its own anchor').toBe(false);
  });

  it('gives up the toasts before the disclaimer when nothing fits', () => {
    const wall: Rect = { left: 0, top: 105, right: 720, bottom: 700 };
    const r = placePopup({
      anchor: { x: 600, y: 760 },
      size: card,
      viewport: narrow,
      topInset: 105,
      avoid: [narrowChip],
      prefer: [wall],
    });
    expect(overlaps(r, narrowChip)).toBe(false);
  });
});

describe('leaderEnd', () => {
  it('ends at the nearest point of the popup box', () => {
    const r: Rect = { left: 324, top: 256, right: 604, bottom: 476 };
    expect(leaderEnd({ x: 300, y: 500 }, r)).toEqual({ x: 324, y: 476 });
    expect(leaderEnd({ x: 400, y: 300 }, r)).toEqual({ x: 400, y: 300 });
  });
});
