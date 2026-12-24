import { MathUtils, Matrix4, type PerspectiveCamera, type Vector2 } from 'three';
import { GROUND_Y } from '../scene/Ground';
import { COLUMN, POND } from './fountain';
import { LANDMARKS, LANDMARK_PARTS } from './landmarks';
import street from './street.json';
import { corners } from './worldGeometry';

/** A place on a wall where a name can stand: metres, over the ground of the streets, and the way the wall looks. */
interface Spot {
  x: number;
  z: number;
  nx: number;
  nz: number;
  foot: number;
  top: number;
}

export interface Label {
  name: string;
  en?: string | undefined;
  spots: readonly Spot[];
}

const SPOT_M = 12;

function spots(outline: readonly Vector2[], foot: number, top: number): Spot[] {
  return outline.flatMap((a, i) => {
    const b = outline[(i + 1) % outline.length]!;
    const length = a.distanceTo(b);
    const n = Math.max(1, Math.round(length / SPOT_M));
    const [nx, nz] = [(b.y - a.y) / length, (b.x - a.x) / length];
    return Array.from({ length: n }, (_, k) => {
      const at = a.clone().lerp(b, (k + 0.5) / n);
      // A little before the wall.
      return { x: at.x + nx * 0.6, z: -at.y + nz * 0.6, nx, nz, foot, top };
    });
  });
}

/** The column stands for the monument, which is a work of art and is not copied (decision 603). */
const MONUMENT: Label = {
  name: 'Monumen Selamat Datang',
  en: 'Selamat Datang Monument',
  spots: Array.from({ length: 12 }, (_, i) => {
    const [nx, nz] = [Math.cos((i * Math.PI) / 6), Math.sin((i * Math.PI) / 6)];
    return { x: POND.x + nx * (COLUMN.r + 0.3), z: POND.z + nz * (COLUMN.r + 0.3), nx, nz, foot: 0, top: COLUMN.top };
  }),
};

/** Every name, on the tallest parts of its building. */
export const LABELS: readonly Label[] = [
  ...Object.entries(LANDMARKS).flatMap(([id, { name, en }]) => {
    if (!name) return [];
    const parts = LANDMARK_PARTS.filter((p) => p.id === id);
    const top = Math.max(...parts.map((p) => p.top));
    const foot = Math.min(...parts.map((p) => p.from));
    return [{ name, en, spots: parts.filter((p) => p.top > top * 0.9).flatMap((p) => spots(p.outline, foot, p.top)) }];
  }),
  MONUMENT,
];

interface Prism {
  outline: readonly Vector2[];
  from: number;
  top: number;
  x: number;
  y: number;
  r: number;
}

/** All that can hide a name, with a circle round it. */
const PRISMS: readonly Prism[] = [...LANDMARK_PARTS, ...street.blocks.map(([top, ...ring]) => ({ outline: corners(ring), from: 0, top: top! }))].map(({ outline, from, top }) => {
  const [x, y] = [outline.reduce((sum, p) => sum + p.x, 0) / outline.length, outline.reduce((sum, p) => sum + p.y, 0) / outline.length];
  return { outline, from, top, x, y, r: Math.max(...outline.map((p) => Math.hypot(p.x - x, p.y - y))) };
});

type Point = readonly [x: number, y: number, z: number];

/** Whether a building stands between an eye outside of all of them and a place, or round that place; heights over the ground of the streets. */
export function hidden([ex, ey, ez]: Point, [ax, ay, az]: Point): boolean {
  const [dx, dy] = [ax - ex, -(az - ez)];
  const length2 = dx * dx + dy * dy || 1e-9;
  return PRISMS.some(({ outline, from, top, x, y, r }) => {
    if (from >= Math.max(ey, ay) || top <= Math.min(ey, ay)) return false;
    const k = MathUtils.clamp(((x - ex) * dx + (y + ez) * dy) / length2, 0, 1);
    if ((ex + dx * k - x) ** 2 + (-ez + dy * k - y) ** 2 > r * r) return false;
    let round = false;
    const wall = outline.some((a, i) => {
      const b = outline[(i + 1) % outline.length]!;
      const [ux, uy] = [b.x - a.x, b.y - a.y];
      const cross = dx * uy - dy * ux;
      if (cross === 0) return false;
      const [wx, wy] = [a.x - ex, a.y + ez];
      const t = (wx * uy - wy * ux) / cross;
      const s = (wx * dy - wy * dx) / cross;
      if (t <= 0 || s < 0 || s >= 1) return false;
      if (t < 1) {
        const height = ey + (ay - ey) * t;
        return height > from && height < top;
      }
      // An odd number of walls beyond the place: it lies within them.
      round = !round;
      return false;
    });
    return wall || (round && ay > from && ay < top);
  });
}

/**
 * CSS pixels at the edges of the picture that the bars cover. On a phone they hang at the top, and the sheet comes from below: a name goes
 * between the toolbar and the floor switch or, where it does not fit there, under both.
 */
const BARS = {
  wide: [{ top: 180, bottom: 200, left: 130, right: 130 }],
  narrow: [
    { top: 130, bottom: 300, left: 66, right: 132 },
    { top: 280, bottom: 300, left: 8, right: 8 },
  ],
} as const;
/** Narrower than this it is a phone, as in app.css. */
const NARROW_PX = 600;
/** Of a low picture the bars take this share at most: it has names too. */
const MOST = 0.42;
/** An eye at least this far over the ground of the streets is out of doors. */
const OUTSIDE_M = 1;
/** Metres: names farther off do not show. */
const FAR_M = 520;
/** CSS pixels: how high a name is, how far over its place it stands, and the least room between two. */
export const LABEL_PX = { height: 24, lift: 6, gap: 6 } as const;

export interface Place {
  at: Point;
  /** 0 where it is out of the picture, too far off, behind a building or under a nearer name. */
  show: 0 | 1;
}

const GROUND = new Matrix4().makeTranslation(0, GROUND_Y, 0);

/**
 * Where each name stands for this camera: on the middle of what is to be seen of its building, at its roof or, when that is over the
 * picture, as high as the picture goes. In CSS pixels: the size of the picture, `widths`, and how much of it an open panel covers on the right.
 */
export function placeLabels(camera: PerspectiveCamera, width: number, height: number, widths: readonly number[], panel = 0): Place[] {
  const m = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(GROUND).elements;
  const eye: Point = [camera.position.x, camera.position.y - GROUND_Y, camera.position.z];
  const bars = (width < NARROW_PX ? BARS.narrow : BARS.wide).map(({ top, bottom, left, right }) => ({
    roof: 1 - 2 * Math.min(top / height, MOST),
    floor: 2 * Math.min(bottom / height, MOST) - 1,
    left: (2 * left) / width - 1,
    right: 1 - (2 * Math.max(right, panel)) / width,
  }));
  // On the stairs and in the passages of an entrance the streets show through its opening, but names would show through its walls.
  const outside = eye[1] > OUTSIDE_M;
  const found = LABELS.map(({ spots: list }, i) => {
    if (!outside) return null;
    const half = widths[i]! / width;
    const seen: { at: Point; x: number; y: number }[] = [];
    for (const { x, z, nx, nz, foot, top } of list) {
      if ((eye[0] - x) * nx + (eye[2] - z) * nz <= 0) continue;
      // Up along the wall the place in the picture is (a + b h) / (c + d h).
      const [a, b, c, d] = [m[1]! * x + m[9]! * z + m[13]!, m[5]!, m[3]! * x + m[11]! * z + m[15]!, m[7]!];
      for (const { roof, floor, left, right } of bars) {
        const high = Math.min(top, (roof * c - a) / (b - roof * d));
        const w = c + d * high;
        if (w <= 0 || high < foot + 1 || (a + b * high) / w < floor) continue;
        const across = (m[0]! * x + m[4]! * high + m[8]! * z + m[12]!) / w;
        if (across - half < left || across + half > right) continue;
        const at: Point = [x, high, z];
        if (!hidden(eye, at)) seen.push({ at, x: across, y: (a + b * high) / w });
        break;
      }
    }
    if (!seen.length) return null;
    const middle = (Math.min(...seen.map((s) => s.x)) + Math.max(...seen.map((s) => s.x))) / 2;
    const best = seen.reduce((p, q) => (Math.abs(q.x - middle) < Math.abs(p.x - middle) ? q : p));
    return { ...best, i, metres: Math.hypot(best.at[0] - eye[0], best.at[1] - eye[1], best.at[2] - eye[2]) };
  });
  const places: Place[] = LABELS.map((_, i) => ({ at: found[i]?.at ?? [0, 0, 0], show: 0 }));
  const taken: { x: number; y: number; half: number }[] = [];
  for (const f of found.filter((p) => p !== null).sort((p, q) => p.metres - q.metres)) {
    const box = { x: (f.x * width) / 2, y: (f.y * height) / 2, half: widths[f.i]! / 2 };
    if (f.metres > FAR_M || taken.some((t) => Math.abs(t.x - box.x) < t.half + box.half + LABEL_PX.gap && Math.abs(t.y - box.y) < LABEL_PX.height + LABEL_PX.gap)) continue;
    taken.push(box);
    places[f.i]!.show = 1;
  }
  return places;
}
