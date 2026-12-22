import { describe, expect, it } from 'vitest';
import { leaderEnd, placePopup, placePopups, type Rect } from './placement';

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

  it('never goes under the header', () => {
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

describe('placePopups under three toasts beside the floor switch at 720x780', () => {
  const chip720: Rect = { left: 0, top: 748, right: 720, bottom: 780 };
  const strip: Rect = { left: 60, top: 640, right: 656, bottom: 740 };
  const floors: Rect = { left: 12, top: 64, right: 125, bottom: 194 };
  const toolbar: Rect = { left: 12, top: 206, right: 50, bottom: 500 };
  const toasts: Rect[] = [[64, 142], [150, 228], [236, 294]].map(([top, bottom]) => ({ left: 296, top: top!, right: 656, bottom: bottom! }));
  const card = { width: 280, height: 197 };
  const context = { viewport: { width: 720, height: 780 }, topInset: 52, avoid: [chip720, strip, floors], prefer: [...toasts, toolbar] };

  it('the first popup makes room for the second, and both then stay', () => {
    let previous: Rect[] = [];
    for (let i = 0; i < 40; i++) {
      const anchors = [{ x: 180 + (i % 2), y: 488 }, { x: 380 + (i % 3), y: 400 }];
      const placed = placePopups(anchors.map((anchor, n) => ({ anchor, size: card, previous: previous[n] })), context);
      const [a, b] = placed as [Rect, Rect];
      for (const r of placed) for (const o of [chip720, strip, floors, toolbar, ...toasts]) expect(overlaps(r, o), JSON.stringify([r, o])).toBe(false);
      expect(overlaps(a, b)).toBe(false);
      if (previous.length) expect(placed).toEqual(previous);
      previous = placed;
    }
  });
});

describe('placePopups over time', () => {
  const card = { width: 280, height: 220 };
  const wideToasts: Rect[] = [103, 175, 247].map((top) => ({ left: 1064, top, right: 1424, bottom: top + 64 }));
  const step = (a: Rect, b: Rect) => Math.abs(a.left - b.left) + Math.abs(a.top - b.top);

  it('does not jump when the anchor moves a pixel at a time beside the toasts', () => {
    const view = { width: 1440, height: 900 };
    const chip1440: Rect = { left: 987, top: 836, right: 1424, bottom: 884 };
    let previous: Rect | undefined;
    for (let x = 700; x <= 900; x += 1) {
      const [r] = placePopups([{ anchor: { x, y: 330 }, size: card, previous }], {
        viewport: view,
        topInset: 87,
        avoid: [chip1440],
        prefer: wideToasts,
      });
      if (previous) expect(step(previous, r!), `anchor x ${x}`).toBeLessThanOrEqual(64);
      previous = r;
    }
  });

  it('follows a moving anchor exactly while its usual place is free', () => {
    let previous: Rect | undefined;
    for (let x = 300; x <= 360; x += 3) {
      const [r] = placePopups([{ anchor: { x, y: 500 }, size: card, previous }], {
        viewport: { width: 1280, height: 800 },
        topInset: 51,
        avoid: [chip],
        prefer: [],
      });
      expect(r!.left, `anchor x ${x}`).toBe(x + 24);
      previous = r;
    }
  });

  it('holds its place while the anchor wobbles across the middle of a narrow window', () => {
    const narrow = { width: 720, height: 780 };
    const chip720: Rect = { left: 267, top: 716, right: 704, bottom: 764 };
    const toasts: Rect[] = [121, 193, 265].map((top) => ({ left: 344, top, right: 704, bottom: top + 64 }));
    let previous: Rect | undefined;
    const seen = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const [r] = placePopups([{ anchor: { x: i % 2 ? 361 : 359, y: 373 }, size: card, previous }], {
        viewport: narrow,
        topInset: 105,
        avoid: [chip720],
        prefer: toasts,
      });
      if (i > 0) seen.add(`${r!.left},${r!.top}`);
      previous = r;
    }
    expect(seen.size).toBe(1);
  });

  it('finds room for two popups whose anchors are close together', () => {
    const narrow = { width: 720, height: 780 };
    const chip720: Rect = { left: 267, top: 716, right: 704, bottom: 764 };
    const size = { width: 280, height: 212 };
    for (let y = 500; y <= 580; y += 10) {
      for (const gap of [0, 10, 30, 60]) {
        const [a, b] = placePopups(
          [
            { anchor: { x: 200, y }, size },
            { anchor: { x: 200 + gap, y }, size },
          ],
          { viewport: narrow, topInset: 105, avoid: [chip720], prefer: [] },
        );
        const at = `anchors y ${y}, ${gap} px apart`;
        expect(overlaps(a!, b!), `${at}: the two popups`).toBe(false);
        expect(overlaps(a!, chip720) || overlaps(b!, chip720), `${at}: the chip`).toBe(false);
      }
    }
  });

  it('keeps its place when its height changes', () => {
    const narrow = { width: 720, height: 780 };
    const chip720: Rect = { left: 267, top: 716, right: 704, bottom: 764 };
    const toasts: Rect[] = [121, 193, 265].map((top) => ({ left: 344, top, right: 704, bottom: top + 64 }));
    const ctx = { viewport: narrow, topInset: 105, avoid: [chip720], prefer: toasts };
    const [first] = placePopups([{ anchor: { x: 361, y: 373 }, size: { width: 280, height: 212 } }], ctx);
    const [held] = placePopups(
      [{ anchor: { x: 359, y: 373 }, size: { width: 280, height: 214 }, previous: first }],
      ctx,
    );
    expect({ left: held!.left, top: held!.top }).toEqual({ left: first!.left, top: first!.top });
  });

  it('moves the first popup when the second has no room beside it', () => {
    const narrow = { width: 720, height: 780 };
    const chip720: Rect = { left: 267, top: 716, right: 704, bottom: 764 };
    const size = { width: 280, height: 212 };
    const [a, b] = placePopups(
      [
        { anchor: { x: 176, y: 536 }, size },
        { anchor: { x: 300, y: 536 }, size },
      ],
      { viewport: narrow, topInset: 105, avoid: [chip720], prefer: [] },
    );
    for (const [r, name] of [[a!, 'first'], [b!, 'second']] as const) {
      expect(overlaps(r, chip720), `${name} over the chip`).toBe(false);
      expect(r.left >= 0 && r.right <= 720 && r.top >= 105 && r.bottom <= 780, `${name} inside`).toBe(true);
    }
    expect(overlaps(a!, b!), 'the two popups').toBe(false);
  });
});

describe('leaderEnd', () => {
  it('ends at the nearest point of the popup box', () => {
    const r: Rect = { left: 324, top: 256, right: 604, bottom: 476 };
    expect(leaderEnd({ x: 300, y: 500 }, r)).toEqual({ x: 324, y: 476 });
    expect(leaderEnd({ x: 400, y: 300 }, r)).toEqual({ x: 400, y: 300 });
  });
});
