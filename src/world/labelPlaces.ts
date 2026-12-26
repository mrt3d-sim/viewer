import { MathUtils, Matrix4, Vector2, type PerspectiveCamera } from 'three';
import { GROUND_Y } from '../scene/Ground';
import { inRect } from '../scene/layout';
import { SHOP_BOXES, STATION_BOXES } from './busStation';
import { HOUSE_HULLS } from './entranceHouses';
import { COLUMN, POND } from './fountain';
import { SHELTER_ROOF, SHELTER_SIGN, type Box } from './furniture';
import { LANDMARKS, LANDMARK_PARTS } from './landmarks';
import street from './street.json';
import { PAVEMENT_Y, STOPS } from './thamrin';
import { corners } from './worldGeometry';

type Point = readonly [x: number, y: number, z: number];

const STATION = 'bus-station';
const MONUMENT = 'monument';

/** What can stand before a name or behind it: heights over the ground of the streets, a circle round it and the corners of a box round it. */
interface Prism {
  /** Of the building with a name. */
  id?: string | undefined;
  outline: readonly Vector2[];
  from: number;
  top: number;
  x: number;
  y: number;
  r: number;
  box: readonly Point[];
}

function prism(outline: readonly Vector2[], from: number, top: number, id?: string): Prism {
  const [xs, ys] = [outline.map((p) => p.x), outline.map((p) => p.y)];
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const [x, y] = [(x0 + x1) / 2, (y0 + y1) / 2];
  const box = [from, top].flatMap((h): Point[] => [[x0, h, -y0], [x1, h, -y0], [x1, h, -y1], [x0, h, -y1]]);
  return { id, outline, from, top, x, y, r: Math.max(...outline.map((p) => Math.hypot(p.x - x, p.y - y))), box };
}
const rough = ({ x: [x0, x1], z: [z0, z1], top }: Box): Prism => prism([new Vector2(x0, -z1), new Vector2(x1, -z1), new Vector2(x1, -z0), new Vector2(x0, -z0)], 0, top, STATION);

/** The column stands for the monument, which is a work of art and is not copied (decision 603). */
const pillar = (r: number): Prism => prism(Array.from({ length: 12 }, (_, i) => new Vector2(r, 0).rotateAround(new Vector2(), (i * Math.PI) / 6).add(new Vector2(POND.x, -POND.z))), 0, COLUMN.top, MONUMENT);

const BUILDINGS: readonly Prism[] = [...LANDMARK_PARTS.map((p) => prism(p.outline, p.from, p.top, p.id)), ...street.blocks.map(([top, ...ring]) => prism(corners(ring), 0, top!))];
const WALLS: readonly Prism[] = [...BUILDINGS, ...STATION_BOXES.map(rough)];
/** Over these no name lies but their own, also when they stand behind its building: it would read as theirs. */
const APART: readonly Pick<Prism, 'id' | 'box'>[] = [
  ...HOUSE_HULLS.map((box) => ({ box })),
  // The stop on the east side is turned round.
  ...STOPS.flatMap(({ x, z }) => [SHELTER_ROOF, SHELTER_SIGN].map((part) => ({ box: part.x.flatMap((a) => part.y.flatMap((h) => part.z.map((b): Point => [x - Math.sign(z) * a, PAVEMENT_Y + h, z - Math.sign(z) * b]))) }))),
  pillar(COLUMN.r),
];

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
  id: string;
  name: string;
  en?: string | undefined;
  /** Shows from the start; the others have a switch of their own (decision 650). */
  known: boolean;
  spots: readonly Spot[];
}

const SPOT_M = 12;

function spots({ outline, top }: Pick<Prism, 'outline' | 'top'>, foot = 0): Spot[] {
  return outline.flatMap((a, i) => {
    const b = outline[(i + 1) % outline.length]!;
    const length = a.distanceTo(b);
    const n = Math.max(1, Math.round(length / SPOT_M));
    const [nx, nz] = [(b.y - a.y) / length, (b.x - a.x) / length];
    return Array.from({ length: n }, (_, k) => {
      const at = a.clone().lerp(b, (k + 0.5) / n);
      return { x: at.x, z: -at.y, nx, nz, foot, top };
    });
  });
}

/** Every name, on the tallest parts of its building. */
export const LABELS: readonly Label[] = [
  ...Object.entries(LANDMARKS).flatMap(([id, { name, en, known = false }]) => {
    if (!name) return [];
    const parts = LANDMARK_PARTS.filter((p) => p.id === id);
    const top = Math.max(...parts.map((p) => p.top));
    const foot = Math.min(...parts.map((p) => p.from));
    return [{ id, name, en, known, spots: parts.filter((p) => p.top > top * 0.9).flatMap((p) => spots(p, foot)) }];
  }),
  { id: MONUMENT, name: 'Monumen Selamat Datang · patung tidak dimodelkan', en: 'Selamat Datang Monument · statue not modelled', known: true, spots: spots(pillar(COLUMN.tip)) },
  // Without the sponsor in its real name (decisions 602, 612 and 650).
  { id: STATION, name: 'Halte Bundaran HI', en: 'Bundaran HI bus station', known: true, spots: SHOP_BOXES.flatMap((box) => spots(rough(box))) },
];

/** Whether something stands between an eye outside of all of them and a place, or round that place. */
export function hidden([ex, ey, ez]: Point, [ax, ay, az]: Point, by = BUILDINGS): boolean {
  const [dx, dy] = [ax - ex, -(az - ez)];
  const length2 = dx * dx + dy * dy || 1e-9;
  return by.some(({ outline, from, top, x, y, r }) => {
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

/** What a flight must not go through: the buildings, the bus station and the houses of the entrances. */
const SOLID: readonly Prism[] = [
  ...WALLS,
  ...HOUSE_HULLS.map((hull) => {
    const [xs, ys, zs] = [0, 1, 2].map((axis) => hull.map((p) => p[axis]!)) as [number[], number[], number[]];
    return rough({ x: [Math.min(...xs), Math.max(...xs)], z: [Math.min(...zs), Math.max(...zs)], top: Math.max(...ys) });
  }),
];
/** Whether a way through the air over the streets, as places in the world, goes through nothing. */
export const isFree = (way: readonly Point[]): boolean => {
  const over = way.map(([x, y, z]): Point => [x, y - GROUND_Y, z]);
  return over.slice(1).every((at, i) => !hidden(over[i]!, at, SOLID));
};

/** A piece of the picture, from -1 to 1 like the picture. */
interface Piece {
  left: number;
  right: number;
  low: number;
  high: number;
}
const PICTURE: Piece = { left: -1, right: 1, low: -1, high: 1 };

/** Corners before the camera: across, up and how far off, as they are before the division by that. */
type Seen = readonly Point[];

/** Whether something is wholly beside a piece of the picture, or behind the eye; near a corner of the piece it may say no too early. */
const beside = (seen: Seen, { left, right, low, high }: Piece): boolean =>
  seen.every(([, , w]) => w <= 0) || seen.every(([x, , w]) => x < left * w) || seen.every(([x, , w]) => x > right * w) || seen.every(([, y, w]) => y < low * w) || seen.every(([, y, w]) => y > high * w);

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
/** Of a wall seen from its end so little shows that a name on it would stand beside the building: the sine of that angle. */
const EDGE_ON = 0.2;
/** So many times as far off as the building of a name they are too small in the picture for that. */
const FAR_BEHIND = 3;
/** Metres: names farther off do not show. */
const FAR_M = 520;
/** CSS pixels: how high a name is and how much a second line adds, how far over its place it stands, how much of its building shows under that, and the least room between two. */
export const LABEL_PX = { height: 24, line: 16, lift: 6, under: 12, gap: 6 } as const;
/** What is said about a building goes under its name. */
export const labelLines = (name: string): string[] => name.split(' · ');
export const labelHeight = (lines: readonly string[]): number => LABEL_PX.height + (lines.length - 1) * LABEL_PX.line;
/** CSS pixels from one look at what lies behind a name to the next. */
const LOOK_PX = 24;
/** So much nearer to the middle, in halves of the picture, another place must be to take a name away from the one where it stands. */
const HOLD = 0.3;

export interface Place {
  at: Point;
  /** 0 where it is out of the picture, too far off, behind something or over something that is not its own, or under a nearer name. */
  show: 0 | 1;
}

/** Such a place in the picture: from -1 to 1, and how far off, as before the division by that. */
interface Stand {
  at: Point;
  x: number;
  y: number;
  w: number;
}

const GROUND = new Matrix4().makeTranslation(0, GROUND_Y, 0);

/**
 * Where each name stands for this camera: on the middle of what is to be seen of its building, at its roof or, when that is over the
 * picture, as high as the picture goes; from there to the side until nothing nearer lies behind it, and no house of an entrance or roof of a side stop unless far off.
 * In CSS pixels: the size of the picture, `sizes` (width and height of each name), and how much of it an open panel covers on the right. `last`: the places of the look before.
 */
export function placeLabels(labels: readonly Label[], camera: PerspectiveCamera, width: number, height: number, sizes: readonly (readonly [width: number, height: number])[], panel = 0, last: readonly Place[] = []): Place[] {
  const m = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(GROUND).elements;
  const eye: Point = [camera.position.x, camera.position.y - GROUND_Y, camera.position.z];
  const bars = (width < NARROW_PX ? BARS.narrow : BARS.wide).map(({ top, bottom, left, right }) => ({
    roof: 1 - 2 * Math.min(top / height, MOST),
    floor: 2 * Math.min(bottom / height, MOST) - 1,
    left: (2 * left) / width - 1,
    right: 1 - (2 * Math.max(right, panel)) / width,
  }));
  // On the stairs and in the passages of an entrance the streets show through its opening, but names would show through its walls; under the bus station they would stand on its ceiling.
  const indoors = eye[1] <= OUTSIDE_M || STATION_BOXES.some((box) => inRect(box, eye[0], eye[2]) && eye[1] < box.top);
  if (indoors) return labels.map(() => ({ at: [0, 0, 0], show: 0 }));
  const inPicture = <T extends { box: readonly Point[] }>(all: readonly T[]): (T & { seen: Seen })[] =>
    all
      .map((p) => ({ ...p, seen: p.box.map(([x, y, z]): Point => [m[0]! * x + m[4]! * y + m[8]! * z + m[12]!, m[1]! * x + m[5]! * y + m[9]! * z + m[13]!, m[3]! * x + m[7]! * y + m[11]! * z + m[15]!]) }))
      .filter(({ seen }) => !beside(seen, PICTURE));
  const apart = inPicture(APART);
  const walls = inPicture(WALLS);
  const [axes, lens] = [camera.matrixWorld.elements, camera.projectionMatrix.elements];
  const under = (2 * LABEL_PX.under) / height;
  const gap = (2 * LABEL_PX.gap) / width;
  /** Whether the plate of a name lies over nothing nearer than its building, and over none of what stands apart, but far behind it. */
  const free = (id: string, [px, high]: readonly [number, number], { at, x, y, w }: Stand): boolean => {
    const half = px / width;
    const plate: Piece = { left: x - half - gap, right: x + half + gap, low: y - under, high: y + (2 * (LABEL_PX.lift + high)) / height };
    const over = (p: { id?: string | undefined; seen: Seen }): boolean => p.id !== id && !beside(p.seen, plate);
    if (apart.some((p) => p.seen.some(([, , far]) => far < FAR_BEHIND * w) && over(p))) return false;
    const near = walls.filter(over);
    const steps = Math.ceil(px / LOOK_PX);
    const [right, up] = [(half * w) / lens[0]!, (2 * w) / height / lens[5]!];
    for (let k = -steps; k <= steps; k += 2) {
      for (const lift of [LABEL_PX.lift, LABEL_PX.lift + high]) {
        const [r, u] = [(k / steps) * right, lift * up];
        if (hidden(eye, [at[0] + axes[0]! * r + axes[4]! * u, at[1] + axes[1]! * r + axes[5]! * u, at[2] + axes[2]! * r + axes[6]! * u], near)) return false;
      }
    }
    return true;
  };
  const found = labels.map(({ id, spots: list }, i) => {
    const half = sizes[i]![0] / width;
    /** A second line needs room under the bars too. */
    const second = (2 * (sizes[i]![1] - LABEL_PX.height)) / height;
    const seen: Stand[] = [];
    for (const { x, z, nx, nz, foot, top } of list) {
      const [dx, dz] = [eye[0] - x, eye[2] - z];
      if (dx * nx + dz * nz <= EDGE_ON * Math.hypot(dx, dz)) continue;
      // Up along the wall the place in the picture is (a + b h) / (c + d h).
      const [a, b, c, d] = [m[1]! * x + m[9]! * z + m[13]!, m[5]!, m[3]! * x + m[11]! * z + m[15]!, m[7]!];
      const upTo = (y: number): number => (y * c - a) / (b - y * d);
      for (const { roof, floor, left, right } of bars) {
        const high = Math.min(top, upTo(roof - second));
        const w = c + d * high;
        const y = (a + b * high) / w;
        if (w <= 0 || y < floor) continue;
        const low = upTo(y - under);
        // The monument has its pond round its foot: where the bars leave no other room, its name lies on the water.
        const k = eye[1] / (eye[1] - low);
        const water = id === MONUMENT && Math.hypot(eye[0] + (x - eye[0]) * k - POND.x, eye[2] + (z - eye[2]) * k - POND.z) < POND.r;
        // The bus station has its name over its roof only: lower down it would lie on a ceiling.
        if ((low < foot && !water) || (id === STATION && high < top)) continue;
        const across = (m[0]! * x + m[4]! * high + m[8]! * z + m[12]!) / w;
        if (across - half < left || across + half > right) continue;
        // Asked a little before the wall, which would hide it otherwise.
        const before: Point = [eye[0] + (x - eye[0]) * 0.999, eye[1] + (low - eye[1]) * 0.999, eye[2] + (z - eye[2]) * 0.999];
        if (!hidden(eye, before, walls)) seen.push({ at: [x, high, z], x: across, y, w });
        break;
      }
    }
    if (!seen.length) return null;
    const middle = (Math.min(...seen.map((s) => s.x)) + Math.max(...seen.map((s) => s.x))) / 2;
    const kept = last[i]?.show ? last[i]!.at : null;
    // Of two places as good as each other each would have the name in turns.
    const far = ({ at, x }: Stand): number => Math.abs(x - middle) - (at[0] === kept?.[0] && at[2] === kept[2] ? HOLD : 0);
    const best = seen.sort((p, q) => far(p) - far(q)).find((stand) => free(id, sizes[i]!, stand));
    return best ? { ...best, i, metres: Math.hypot(best.at[0] - eye[0], best.at[1] - eye[1], best.at[2] - eye[2]) } : null;
  });
  const places: Place[] = labels.map((_, i) => ({ at: found[i]?.at ?? [0, 0, 0], show: 0 }));
  const taken: { x: number; y: number; half: number; high: number }[] = [];
  for (const f of found.filter((q) => q !== null).sort((q, r) => q.metres - r.metres)) {
    const box = { x: (f.x * width) / 2, y: (f.y * height) / 2, half: sizes[f.i]![0] / 2, high: sizes[f.i]![1] + LABEL_PX.gap };
    if (f.metres > FAR_M || taken.some((t) => Math.abs(t.x - box.x) < t.half + box.half + LABEL_PX.gap && t.y < box.y + box.high && box.y < t.y + t.high)) continue;
    taken.push(box);
    places[f.i]!.show = 1;
  }
  return places;
}
