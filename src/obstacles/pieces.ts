import { Plane, Vector3 } from 'three';
import type { P3 } from '../world/solid';
import type { Obstacle, Spot } from './obstacles';

/** Two heights that differ by less are one. */
const FLAT_M = 0.02;
/** So far a corner may lie before a face of something that has no dents. */
const DENT_M = 1e-3;
/** What has more triangles than this is no box and no post. */
const MANY = 120;
/** So much may be missing at its sides, in square metres. */
const OPEN_M2 = 1e-3;

/** What goes round some places from outside, against the clock as x and −z. */
function around(spots: readonly Spot[]): Spot[] {
  const list = [...spots].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (of: readonly Spot[]): Spot[] => {
    const out: Spot[] = [];
    for (const p of of) {
      for (let a = out.at(-2), b = out.at(-1); a && b && (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) <= 1e-9; a = out.at(-2), b = out.at(-1)) out.pop();
      out.push(p);
    }
    return out.slice(0, -1);
  };
  const ring = [...half(list), ...half(list.reverse())];
  return ring.length ? ring : [spots[0]!];
}

/** Of a piece without dents: over each place from its lowest face that looks down to its highest that looks up, as far as they lie `level` one height serves. */
function whole(name: string, corners: readonly P3[], planes: readonly Plane[]): Obstacle {
  const ys = corners.map(([, y]) => y);
  const [low, high] = [Math.min(...ys), Math.max(...ys)];
  const at = around(corners.map(([x, , z]) => [x, z]));
  const over = ({ normal: { x: a, y: b, z: c }, constant }: Plane) => (x: number, z: number): number => -(a * x + c * z + constant) / b;
  const [up, down] = [1, -1].map((way) => planes.filter(({ normal }) => normal.y * way > 1e-3).map(over).filter((height) => at.some(([x, z]) => Math.abs(height(x, z) - (way > 0 ? high : low)) > FLAT_M))) as [ReturnType<typeof over>[], ReturnType<typeof over>[]];
  return {
    name,
    at,
    low: down.length ? (x, z) => Math.max(low, ...down.map((height) => height(x, z))) : low,
    high: up.length ? (x, z) => Math.min(high, ...up.map((height) => height(x, z))) : high,
  };
}

/** Of an upright face, which from above is a line: where it is cut there. */
function upright(name: string, corners: readonly P3[]): Obstacle {
  const [first] = corners as [P3];
  const [bx, , bz] = corners.reduce((a, b) => (Math.hypot(a[0] - first[0], a[2] - first[2]) < Math.hypot(b[0] - first[0], b[2] - first[2]) ? b : a));
  const [ax, , az] = corners.reduce((a, b) => (Math.hypot(a[0] - bx, a[2] - bz) < Math.hypot(b[0] - bx, b[2] - bz) ? b : a));
  const ys = corners.map(([, y]) => y);
  const [low, high] = [Math.min(...ys), Math.max(...ys)];
  const [ux, uz] = [bx - ax, bz - az];
  const along = (x: number, z: number): number => (ux || uz ? ((x - ax) * ux + (z - az) * uz) / (ux * ux + uz * uz) : 0);
  const line = corners.map(([x, y, z]) => [along(x, z), y] as const);
  // Four corners, upright and level: one height serves. A triangle has only three of them.
  const level = line.every(([k, y]) => (Math.abs(k) < 0.01 || Math.abs(k - 1) < 0.01) && (y - low < FLAT_M || high - y < FLAT_M)) && new Set(line.map(([k, y]) => 2 * Math.round(k) + Number(high - y < FLAT_M))).size === 4;
  const cut = (pick: (...ys: number[]) => number) => (x: number, z: number): number => {
    const k = Math.min(1, Math.max(0, along(x, z)));
    return pick(...line.flatMap(([a, y0], i) => {
      const [b, y1] = line[(i + 1) % line.length]!;
      return (a - k) * (b - k) > 0 ? [] : [a === b ? y0 : y0 + ((y1 - y0) * (k - a)) / (b - a)];
    }));
  };
  return { name, at: [[ax, az], [bx, bz]], low: level ? low : cut(Math.min), high: level ? high : cut(Math.max) };
}

/** What one cannot walk through of something drawn: of a box, a post or a face one shape, of all else one for each triangle. */
export function obstaclesOf(name: string, { corners, triangles }: { corners: readonly P3[]; triangles: readonly number[] }): Obstacle[] {
  const planes: Plane[] = [];
  const points = corners.map((p) => new Vector3(...p));
  const faces = Array.from({ length: triangles.length / 3 }, (_, i) => triangles.slice(3 * i, 3 * i + 3).map((k) => points[k]!) as [Vector3, Vector3, Vector3]);
  const each = (): Obstacle[] => faces.flatMap((face) => obstaclesOf(name, { corners: face.map((p) => p.toArray()), triangles: [0, 1, 2] }));
  const dents = faces.length > MANY || faces.some(([a, b, c]) => {
    const plane = new Plane().setFromCoplanarPoints(a, b, c);
    // Two corners at one place.
    if (plane.normal.lengthSq() < 0.5) return false;
    if (!planes.some(({ normal, constant }) => normal.dot(plane.normal) > 1 - 1e-6 && Math.abs(constant - plane.constant) < DENT_M)) planes.push(plane);
    return points.some((p) => plane.distanceToPoint(p) > DENT_M);
  });
  if (dents) return each();
  if (!planes.length) return [];
  const one = planes[0]!;
  if (points.every((p) => Math.abs(one.distanceToPoint(p)) < DENT_M)) return [Math.abs(one.normal.y) < 0.02 ? upright(name, corners) : whole(name, corners, [one, one.clone().negate()])];
  // Where all its faces look together: nowhere if they close round it, up or down if only its bottom or its top is missing. A bent sheet is open to a side.
  const open = faces.reduce((sum, [a, b, c]) => sum.add(b.clone().sub(a).cross(c.clone().sub(a))), new Vector3());
  return Math.hypot(open.x, open.z) > OPEN_M2 ? each() : [whole(name, corners, planes)];
}
