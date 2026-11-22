export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface PlaceInput {
  anchor: Point;
  size: { width: number; height: number };
  viewport: { width: number; height: number };
  /** Bottom of the sign band + queue rule (+ mock banner). */
  topInset: number;
  /** Rects the popup must never cover (the disclaimer chip). */
  avoid: Rect[];
}

const GAP = 24;
const MARGIN = 8;

const rectAt = (left: number, top: number, w: number, h: number): Rect => ({
  left,
  top,
  right: left + w,
  bottom: top + h,
});

const overlaps = (a: Rect, b: Rect): boolean =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** Popup box up-right of the anchor, flipped/clamped into the safe rect and off every avoided rect. */
export function placePopup({ anchor, size, viewport, topInset, avoid }: PlaceInput): Rect {
  const { width: w, height: h } = size;
  const minX = MARGIN;
  const minY = topInset + MARGIN;
  const maxX = Math.max(minX, viewport.width - MARGIN - w);
  const maxY = Math.max(minY, viewport.height - MARGIN - h);
  const clampX = (x: number) => Math.min(maxX, Math.max(minX, x));
  const clampY = (y: number) => Math.min(maxY, Math.max(minY, y));

  let left = anchor.x + GAP;
  if (left + w > viewport.width - MARGIN) left = anchor.x - GAP - w;
  let top = anchor.y - GAP - h;
  if (top < minY) top = anchor.y + GAP;
  let r = rectAt(clampX(left), clampY(top), w, h);

  for (const a of avoid) {
    if (!overlaps(r, a)) continue;
    const up = rectAt(r.left, clampY(a.top - MARGIN - h), w, h);
    const side = rectAt(clampX(a.left - MARGIN - w), r.top, w, h);
    const candidates = [up, side].filter((c) => !avoid.some((o) => overlaps(c, o)));
    const dist = (c: Rect) => Math.abs(c.left - r.left) + Math.abs(c.top - r.top);
    const best = candidates.sort((x, y) => dist(x) - dist(y))[0];
    r = best ?? rectAt(minX, minY, w, h);
  }
  return r;
}

/** Where the leader line from the anchor meets the popup box. */
export function leaderEnd(anchor: Point, r: Rect): Point {
  return {
    x: Math.min(r.right, Math.max(r.left, anchor.x)),
    y: Math.min(r.bottom, Math.max(r.top, anchor.y)),
  };
}
