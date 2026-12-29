import type { Rect } from '../scene/layout';
import type { P3 } from '../world/solid';

/** A place on the ground. */
export type Spot = readonly [x: number, z: number];
/** Of a ramp, a stair or a roof it is another one from place to place. */
export type Height = number | ((x: number, z: number) => number);

/** What one cannot walk through: an outline from above and its heights from … to, in metres of the scene. Whoever is up there stands on it. */
export interface Obstacle {
  /** What can be opened, a gate or a door, has one of its own. */
  name: string;
  /** Its corners in turn; two are a wall without thickness, one is the middle of something round. */
  at: readonly Spot[];
  /** So far it reaches round them. */
  r?: number;
  low: Height;
  high: Height;
}

/** Somebody who stands or walks. Who is in `passing` himself names that as `self`: he is not in his own way. */
export interface Body {
  /** Half as wide as this. */
  r: number;
  tall: number;
  self?: Obstacle;
}
/** With shoes on. */
export const PERSON: Body = { r: 0.25, tall: 1.85 };
/** One steps up as high as this, a stair or a kerb, and down a little more. */
export const CLIMB_M = 0.2;
const DOWN_M = 0.25;

/** Whatever moves counts as no thinner than this, a line of sight too: it goes on by half of its width at most, so it never jumps over a wall. */
const THIN_M = 0.05;
/** Two pieces of a floor meet: nobody falls through the joint. */
const JOINT_M = 0.01;
const EDGE_M = 1e-3;
/** The maps of what is where, by how large it is: in metres one of their fields, and the largest thing in it. The ground of the city is in none. */
const MAPS = [[1, 8], [16, 500]] as const;
const field = (x: number, z: number): number => x * 65536 + z;
const heightAt = (height: Height, x: number, z: number): number => (typeof height === 'number' ? height : height(x, z));

export const rectangle = ({ x: [x0, x1], z: [z0, z1] }: Rect): Spot[] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

/** From a place to an outline: how far, below 0 inside of it, and the way out of it. */
function gap({ at, r = 0 }: Obstacle, x: number, z: number): [far: number, outX: number, outZ: number] {
  let [least, toX, toZ, inside] = [Infinity, 0, 0, false];
  // Asked for thousands of times in a picture: numbers only, and one root at the end.
  for (let i = 0, j = at.length - 1; i < at.length; j = i++) {
    const [a, b] = [at[j]!, at[i]!];
    const ux = b[0] - a[0];
    const uz = b[1] - a[1];
    const long = ux * ux + uz * uz;
    const k = long ? Math.min(1, Math.max(0, ((x - a[0]) * ux + (z - a[1]) * uz) / long)) : 0;
    const dx = x - a[0] - ux * k;
    const dz = z - a[1] - uz * k;
    const far = dx * dx + dz * dz;
    if (far < least) {
      least = far;
      // On the line itself any side is out.
      toX = far ? dx : uz || 1;
      toZ = far ? dz : -ux;
    }
    if (a[1] > z !== b[1] > z && x < a[0] + (ux * (z - a[1])) / uz) inside = !inside;
  }
  const [far, one] = [Math.sqrt(least), (inside ? -1 : 1) / Math.hypot(toX, toZ)];
  return [inside ? -far - r : far - r, toX * one, toZ * one];
}

/** Whether it fills something between two heights where it reaches into a round space. Where its height changes, not only at the nearest place: a slope rises from there. */
function fills(one: Obstacle, x: number, z: number, r: number, from: number, to: number, far: number, outX: number, outZ: number): boolean {
  const { low, high } = one;
  const at = (px: number, pz: number): boolean => {
    const [y0, y1] = [heightAt(low, px, pz), heightAt(high, px, pz)];
    // A sharp edge has no height there.
    return y0 < y1 + EDGE_M && y0 < to && y1 > from;
  };
  if (at(x - outX * Math.max(0, far), z - outZ * Math.max(0, far))) return true;
  if (typeof low === 'number' && typeof high === 'number') return false;
  const ways = far > 0 ? [[-outX, -outZ]] : [[outX, outZ], [-outX, -outZ], [outZ, -outX], [-outZ, outX]];
  return ways.some(([ux, uz]) => {
    const [px, pz] = [x + ux! * r, z + uz! * r];
    return gap(one, px, pz)[0] <= 0 && at(px, pz);
  });
}

/** With the room round it, for a quick look first. */
interface Entry {
  one: Obstacle;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}
function entryOf(one: Obstacle): Entry {
  const { at, r = 0 } = one;
  const [xs, zs] = [at.map(([x]) => x), at.map(([, z]) => z)];
  return { one, x0: Math.min(...xs) - r, x1: Math.max(...xs) + r, z0: Math.min(...zs) - r, z1: Math.max(...zs) + r };
}

/**
 * All that is solid, on the street and in the station. It answers whether there is room at a place, how far one gets and where one slides along, and how high the ground is.
 * Nothing in here draws or knows a scene.
 */
export class Obstacles {
  private readonly maps = MAPS.map(([size, most]) => ({ size, most, fields: new Map<number, Entry[]>() }));
  private readonly everywhere: Entry[] = [];
  /** Names of the gates and doors that stand open now. */
  readonly open = new Set<string>();
  private now: readonly Entry[] = [];

  constructor(list: readonly Obstacle[] = []) {
    this.add(list);
  }

  /** What is there only now: people, vehicles. It takes the place of what was there before. */
  set passing(list: readonly Obstacle[]) {
    this.now = list.map(entryOf);
  }

  add(list: readonly Obstacle[]): this {
    for (const entry of list.map(entryOf)) {
      const { x0, x1, z0, z1 } = entry;
      const map = this.maps.find(({ most }) => Math.max(x1 - x0, z1 - z0) <= most);
      if (!map) {
        this.everywhere.push(entry);
        continue;
      }
      const { size, fields } = map;
      for (let i = Math.floor(x0 / size); i <= x1 / size; i++) {
        for (let k = Math.floor(z0 / size); k <= z1 / size; k++) {
          const there = fields.get(field(i, k));
          if (there) there.push(entry);
          else fields.set(field(i, k), [entry]);
        }
      }
    }
    return this;
  }

  /** What may be within `r` of a place, some of it twice, but not `self`. */
  private each(x: number, z: number, r: number, look: (one: Obstacle) => void, self?: Obstacle): void {
    const near = (list: readonly Entry[]): void => {
      for (const { one, x0, x1, z0, z1 } of list) if (x > x0 - r && x < x1 + r && z > z0 - r && z < z1 + r && one !== self && !this.open.has(one.name)) look(one);
    };
    for (const { size, fields } of this.maps) {
      for (let i = Math.floor((x - r) / size); i <= (x + r) / size; i++) {
        for (let k = Math.floor((z - r) / size); k <= (z + r) / size; k++) {
          const there = fields.get(field(i, k));
          if (there) near(there);
        }
      }
    }
    near(this.everywhere);
    near(this.now);
  }

  /** The way out of whatever reaches deepest into a round space of radius `r` between two heights, and how far; null where nothing does. */
  private touches(x: number, z: number, r: number, from: number, to: number, self?: Obstacle): { one: Obstacle; deep: number; outX: number; outZ: number } | null {
    let most: { one: Obstacle; deep: number; outX: number; outZ: number } | null = null;
    this.each(x, z, r, (one) => {
      const [far, outX, outZ] = gap(one, x, z);
      if (far >= r || (most && r - far <= most.deep)) return;
      if (fills(one, x, z, r, from, to, far, outX, outZ)) most = { one, deep: r - far, outX, outZ };
    }, self);
    return most;
  }

  /** What is in the way of somebody who stands at a height; null where there is room. */
  inTheWay(x: number, y: number, z: number, { r, tall, self }: Body = PERSON): Obstacle | null {
    return this.touches(x, z, r, y + CLIMB_M, y + tall, self)?.one ?? null;
  }

  /** How far away the nearest thing is that stands in the way of somebody, up to `most`; below `r` there is no room. A stair is in nobody's way, only its sides are. */
  room(x: number, y: number, z: number, most: number, { r, tall }: { r: number; tall: number } = PERSON): number {
    let least = most;
    this.each(x, z, most, (one) => {
      const [far, outX, outZ] = gap(one, x, z);
      if (far < least && fills(one, x, z, r, y + CLIMB_M, y + tall, far, outX, outZ)) least = far;
    });
    return least;
  }

  /** The floor under a place for somebody who comes from a height: the highest one that needs no larger step up. −Infinity over a hole. */
  ground(x: number, z: number, y: number): number {
    let highest = -Infinity;
    this.each(x, z, JOINT_M, (one) => {
      if (gap(one, x, z)[0] > JOINT_M) return;
      const top = heightAt(one.high, x, z);
      if (top <= y + CLIMB_M && top > highest) highest = top;
    });
    return highest;
  }

  /** How far something round gets on the straight way from a to b, 0 … 1: a camera, a thing that flies. 0 if it is in something from the start. */
  reach([ax, ay, az]: P3, [bx, by, bz]: P3, round: number, self?: Obstacle): number {
    const r = Math.max(THIN_M, round);
    const free = (k: number): boolean => {
      const y = ay + (by - ay) * k;
      return !this.touches(ax + (bx - ax) * k, az + (bz - az) * k, r, y - r, y + r, self);
    };
    if (!free(0)) return 0;
    const steps = Math.ceil(Math.hypot(bx - ax, by - ay, bz - az) / r);
    for (let i = 1; i <= steps; i++) {
      if (free(i / steps)) continue;
      let [good, bad] = [(i - 1) / steps, i / steps];
      for (let n = 0; n < 5; n++) {
        const half = (good + bad) / 2;
        if (free(half)) good = half;
        else bad = half;
      }
      return good;
    }
    return 1;
  }

  /** Where somebody comes to who walks (dx, dz) from a place: along what is in the way, up and down steps, never over an edge. */
  walk([x, y, z]: P3, dx: number, dz: number, who: Body = PERSON): P3 {
    // So short that nobody comes to the other side of a thin wall, nor two steps up at once.
    const steps = Math.ceil(Math.hypot(dx, dz) / (Math.max(THIN_M, who.r) / 2));
    let at: P3 = [x, y, z];
    for (let i = 0; i < steps; i++) {
      const [sx, sz] = [dx / steps, dz / steps];
      // Straight on; or, where a corner or an edge stops that, along one of its two parts.
      const next = this.step(at, sx, sz, who) ?? this.step(at, sx, 0, who) ?? this.step(at, 0, sz, who);
      if (!next) break;
      at = next;
    }
    return at;
  }

  private step([fromX, y, fromZ]: P3, dx: number, dz: number, { r: wide, tall, self }: Body): P3 | null {
    const r = Math.max(THIN_M, wide);
    let [x, z] = [fromX + dx, fromZ + dz];
    for (let i = 0; i < 5; i++) {
      const floor = this.ground(x, z, y);
      if (floor < y - DOWN_M) return null;
      const hit = this.touches(x, z, r, floor + CLIMB_M, floor + tall, self);
      if (!hit) return [x, floor, z];
      // One step never leads so deep into a wall: this comes down on his head, and its side may be far away.
      if (hit.deep > r && !this.touches(fromX, fromZ, r, y + CLIMB_M, y + tall, self)) return null;
      x += hit.outX * (hit.deep + 1e-4);
      z += hit.outZ * (hit.deep + 1e-4);
    }
    return null;
  }
}
