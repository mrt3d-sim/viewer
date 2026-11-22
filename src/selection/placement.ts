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
  /** Rects the popup must never cover (the disclaimer chip, the popups placed before it). */
  avoid: Rect[];
  /** Rects it keeps off while there is room (toasts, which paint over it, and the camera presets). */
  prefer?: Rect[];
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

const covered = (r: Rect, others: Rect[]): number =>
  others.reduce(
    (area, o) =>
      overlaps(r, o)
        ? area + (Math.min(r.right, o.right) - Math.max(r.left, o.left)) * (Math.min(r.bottom, o.bottom) - Math.max(r.top, o.top))
        : area,
    0,
  );

/**
 * Popup box up-right of the anchor, flipped/clamped into the safe rect. When that is taken, the nearest box
 * beside what takes it: clear of every avoided rect, covering as little as possible of the preferred ones, off
 * its own anchor, and on the anchor's side of the window so that it leaves the targets across from it free.
 */
export function placePopup({ anchor, size, viewport, topInset, avoid, prefer = [] }: PlaceInput): Rect {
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
  const ideal = rectAt(clampX(left), clampY(top), w, h);
  const taken = [...avoid, ...prefer];
  if (!taken.some((o) => overlaps(ideal, o))) return ideal;

  const xs = [ideal.left, minX, maxX, ...taken.flatMap((o) => [o.left - MARGIN - w, o.right + MARGIN].map(clampX))];
  const ys = [ideal.top, minY, maxY, ...taken.flatMap((o) => [o.top - MARGIN - h, o.bottom + MARGIN].map(clampY))];
  let best: Rect | undefined;
  let bestCovered = Infinity;
  let bestAstray = Infinity;
  let bestMoved = Infinity;
  const onLeft = anchor.x < viewport.width / 2;
  for (const x of xs) {
    for (const y of ys) {
      const r = rectAt(x, y, w, h);
      if (avoid.some((o) => overlaps(r, o))) continue;
      const area = covered(r, prefer);
      const onAnchor = anchor.x >= r.left && anchor.x <= r.right && anchor.y >= r.top && anchor.y <= r.bottom;
      const astray = (onAnchor ? 2 : 0) + (x + w / 2 < viewport.width / 2 === onLeft ? 0 : 1);
      const moved = Math.abs(x - ideal.left) + Math.abs(y - ideal.top);
      const order = area - bestCovered || astray - bestAstray || moved - bestMoved;
      if (best === undefined || order < 0) {
        best = r;
        bestCovered = area;
        bestAstray = astray;
        bestMoved = moved;
      }
    }
  }
  return best ?? rectAt(minX, minY, w, h);
}

/** Where the leader line from the anchor meets the popup box. */
export function leaderEnd(anchor: Point, r: Rect): Point {
  return {
    x: Math.min(r.right, Math.max(r.left, anchor.x)),
    y: Math.min(r.bottom, Math.max(r.top, anchor.y)),
  };
}
