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
  /** Bottom of the header + queue rule (+ mock banner). */
  topInset: number;
  /** Rects the popup must never cover (the disclaimer bar, the popups placed before it). */
  avoid: Rect[];
  /** Rects it keeps off while there is room (toasts, which paint over it, and the camera presets). */
  prefer?: Rect[];
}

const GAP = 24;
const MARGIN = 8;
/** Cost of a popup over its own anchor, and of one on the other side of the window from it. */
const ON_ANCHOR = 2000;
const ACROSS = 150;
/** A placed popup stays unless another place is at least this much better, so it does not flicker. */
const STAY = 60;
const HARD = 1e6;
const SOFT = 10;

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

export interface PlaceContext {
  viewport: { width: number; height: number };
  /** Bottom of the header + queue rule (+ mock banner). */
  topInset: number;
  /** Rects a popup must never cover (the disclaimer bar). */
  avoid: Rect[];
  /** Rects it keeps off while there is room (toasts, which paint over it, and the camera presets). */
  prefer: Rect[];
}

export interface PopupRequest {
  anchor: Point;
  size: { width: number; height: number };
  /** Where this popup was on the last frame. */
  previous?: Rect | undefined;
}

interface Scored {
  rect: Rect;
  cost: number;
}

/** Places for one popup, cheapest first: the best one, and every candidate for a joint search. */
function candidatesFor(
  { anchor, size, previous }: PopupRequest,
  ctx: PlaceContext,
  avoid: Rect[],
  everyPlace = false,
): { best: Scored; all: Scored[] } {
  const { viewport, topInset, prefer } = ctx;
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
  const onLeft = anchor.x < viewport.width / 2;

  const cost = (r: Rect): number => {
    const onAnchor = anchor.x >= r.left && anchor.x <= r.right && anchor.y >= r.top && anchor.y <= r.bottom;
    const across = r !== ideal && (r.left + w / 2 < viewport.width / 2) !== onLeft;
    return (
      covered(r, avoid) * HARD +
      covered(r, prefer) * SOFT +
      (onAnchor && r !== ideal ? ON_ANCHOR : 0) +
      (across ? ACROSS : 0) +
      Math.abs(r.left - ideal.left) +
      Math.abs(r.top - ideal.top)
    );
  };

  const taken = [...avoid, ...prefer];
  const xs = [ideal.left, minX, maxX, ...taken.flatMap((o) => [o.left - MARGIN - w, o.right + MARGIN].map(clampX))];
  const ys = [ideal.top, minY, maxY, ...taken.flatMap((o) => [o.top - MARGIN - h, o.bottom + MARGIN].map(clampY))];
  let best: Scored = { rect: ideal, cost: cost(ideal) };
  const all: Scored[] = [best];
  // Free: follow the anchor exactly, so a popup on a moving train moves with it.
  if (best.cost === 0 && !everyPlace) return { best, all };
  for (const x of xs) {
    for (const y of ys) {
      const rect = rectAt(x, y, w, h);
      const scored = { rect, cost: cost(rect) };
      all.push(scored);
      if (scored.cost < best.cost) best = scored;
    }
  }
  // Its place last frame, at its size now: a popup whose text re-wraps stays where it was.
  if (previous) {
    const kept = rectAt(clampX(previous.left), clampY(previous.top), w, h);
    const scored = { rect: kept, cost: cost(kept) };
    all.push({ rect: kept, cost: scored.cost - STAY });
    if (scored.cost < HARD && scored.cost <= best.cost + STAY) best = scored;
  }
  return { best, all };
}

/**
 * Places the open popups (at most two) clear of the chip and of each other, off the toasts and presets while
 * there is room, near their anchors and steady from frame to frame. When the later one has no free room beside the
 * earlier one, the other order is tried, then both together.
 */
export function placePopups(requests: PopupRequest[], ctx: PlaceContext): Rect[] {
  const run = (order: number[]): { rects: Rect[]; cost: number; clear: boolean } => {
    const rects: Rect[] = new Array(requests.length);
    const avoid = [...ctx.avoid];
    let total = 0;
    let clear = true;
    for (const i of order) {
      const { rect, cost } = candidatesFor(requests[i]!, ctx, avoid).best;
      clear &&= covered(rect, avoid) + covered(rect, ctx.prefer) === 0;
      rects[i] = rect;
      avoid.push(rect);
      total += cost;
    }
    return { rects, cost: total, clear };
  };
  const forward = run(requests.map((_, i) => i));
  if (requests.length < 2 || forward.clear) return forward.rects;
  const backward = run(requests.map((_, i) => requests.length - 1 - i));
  const greedy = backward.cost < forward.cost ? backward : forward;
  if (requests.length !== 2 || greedy.clear) return greedy.rects;
  // Neither order leaves room: search the two popups' places together.
  const [first, second] = requests.map((r) => candidatesFor(r, ctx, ctx.avoid, true).all);
  let pair = { rects: greedy.rects, cost: greedy.cost };
  for (const a of first!) {
    if (a.cost >= HARD) continue;
    for (const b of second!) {
      const cost = a.cost + b.cost + (overlaps(a.rect, b.rect) ? HARD : 0);
      if (cost < pair.cost) pair = { rects: [a.rect, b.rect], cost };
    }
  }
  return pair.rects;
}

/** One popup on its own (no previous place). */
export function placePopup({
  anchor,
  size,
  viewport,
  topInset,
  avoid,
  prefer = [],
}: PopupRequest & Omit<PlaceContext, 'prefer'> & { prefer?: Rect[] }): Rect {
  return placePopups([{ anchor, size }], { viewport, topInset, avoid, prefer })[0]!;
}

/** Where the leader line from the anchor meets the popup box. */
export function leaderEnd(anchor: Point, r: Rect): Point {
  return {
    x: Math.min(r.right, Math.max(r.left, anchor.x)),
    y: Math.min(r.bottom, Math.max(r.top, anchor.y)),
  };
}
