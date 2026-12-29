import type { Rect } from '../scene/layout';
import type { P3 } from '../world/solid';
import { PERSON, type Obstacles } from './obstacles';

/** Somebody who stands there: nobody's middle comes nearer to it than `r`. */
export interface Round {
  x: number;
  z: number;
  r: number;
}

/** Ways are looked for on places so far apart. */
const CELL_M = 0.25;
/** One keeps so far from what is solid where there is room for it, and so much farther than `r` from people. */
const [WALL_M, PEOPLE_M] = [0.8, 0.35];
/** So many times as long a way is as good as one along a wall. */
const TIGHT = 4;
/** A metre up or down is as good as so many on the level: nobody takes a corner over the lowest step of a stair. */
const UP = 3;
/** The search hopes for so much more than the straight way: then it does not look everywhere before it goes along a wall. */
const HOPE = 1.4;
/** Between two looks along a straight way, when it has to be sure. */
const LOOK_M = 0.1;
const DOWN_M = 0.25;

/**
 * Finds ways on foot round what is solid, and round people, on the floor at a height `y` within `area`: the places it looks at lie on its edges and in rows between
 * them. Kerbs are no hindrance; stairs lead to another floor, which has `Paths` of its own. What it has once found out about a place it keeps, so gates and doors that
 * open later need new ones.
 */
export class Paths {
  private readonly many: readonly [x: number, z: number];
  private readonly step: readonly [x: number, z: number];
  /** Of each place: its floor, and how far it is from there to what is solid; below `who.r` nobody can be there. NaN: nobody has looked yet. */
  private readonly floor: Float32Array;
  private readonly room: Float32Array;
  /** Of the way that is looked for now: what it costs up to a place, and the place before it. Valid where `seen` has the number of the search, `people` where `near` has it. */
  private readonly sum: Float32Array;
  private readonly before: Int32Array;
  private readonly seen: Int32Array;
  /** The search that has gone on from a place already. */
  private readonly left: Int32Array;
  private readonly people: Float32Array;
  private readonly near: Int32Array;
  private search = 0;
  /** A heap: places, the one with the least hope first. */
  private readonly heap: number[] = [];
  private readonly hope: number[] = [];

  constructor(
    private readonly solid: Obstacles,
    private readonly area: Rect,
    private readonly y: number,
    private readonly who: { r: number; tall: number } = PERSON,
  ) {
    const { x, z } = area;
    this.many = [x, z].map(([from, to]) => Math.max(2, Math.round((to - from) / CELL_M) + 1)) as [number, number];
    this.step = [(x[1] - x[0]) / (this.many[0] - 1), (z[1] - z[0]) / (this.many[1] - 1)];
    const all = this.many[0] * this.many[1];
    this.floor = new Float32Array(all).fill(NaN);
    this.room = new Float32Array(all);
    this.sum = new Float32Array(all);
    this.before = new Int32Array(all);
    this.seen = new Int32Array(all);
    this.left = new Int32Array(all);
    this.people = new Float32Array(all);
    this.near = new Int32Array(all);
  }

  private xOf = (n: number): number => this.area.x[0] + Math.floor(n / this.many[1]) * this.step[0];
  private zOf = (n: number): number => this.area.z[0] + (n % this.many[1]) * this.step[1];

  private look(n: number): void {
    const [x, z] = [this.xOf(n), this.zOf(n)];
    const floor = this.solid.ground(x, z, this.y);
    this.floor[n] = floor;
    this.room[n] = floor < this.y - DOWN_M ? -1 : this.solid.room(x, floor, z, WALL_M, this.who);
  }

  /** Looks at the places before anybody asks, for so many milliseconds. True when it knows all of them. */
  prepare(ms: number): boolean {
    const until = performance.now() + ms;
    for (let i = 0; i < this.floor.length; i++) {
      if (!Number.isNaN(this.floor[i]!)) continue;
      if (performance.now() > until) return false;
      this.look(i);
    }
    return true;
  }

  /** What a metre costs with so much room beside one; Infinity where there is too little. */
  private toll(room: number): number {
    if (room < this.who.r + 0.005) return Infinity;
    return room >= WALL_M ? 1 : 1 + (TIGHT - 1) * ((WALL_M - room) / (WALL_M - this.who.r)) ** 2;
  }

  /** The same for a place of the rows, with the people near it. */
  private at(n: number, y: number): number {
    if (Number.isNaN(this.floor[n]!)) this.look(n);
    if (Math.abs(this.floor[n]! - y) > DOWN_M) return Infinity;
    return this.toll(this.room[n]!) + (this.near[n] === this.search ? this.people[n]! : 0);
  }

  /** What a straight way costs, as the places beside it know it; Infinity when it leads through something, or too near to somebody. */
  private straight([ax, from, az]: P3, [bx, , bz]: P3, others: readonly Round[]): number {
    const [dx, dz] = [bx - ax, bz - az];
    const long = Math.sqrt(dx * dx + dz * dz);
    for (const { x, z, r } of others) {
      const k = long ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (long * long))) : 0;
      if ((ax + dx * k - x) ** 2 + (az + dz * k - z) ** 2 < r * r) return Infinity;
    }
    const looks = Math.max(1, Math.ceil(long / CELL_M));
    let [sum, y, climbed] = [0, from, 0];
    for (let i = 1; i <= looks; i++) {
      const n = this.nearest(ax + (dx * i) / looks, az + (dz * i) / looks);
      if (Number.isNaN(this.floor[n]!)) this.look(n);
      const up = Math.abs(this.floor[n]! - y);
      if (up > DOWN_M) return Infinity;
      climbed += up;
      y = this.floor[n]!;
      sum += this.toll(this.room[n]!) + (this.near[n] === this.search ? Math.min(1, this.people[n]!) : 0);
      if (sum === Infinity) return Infinity;
    }
    return (sum / looks) * long + climbed * UP;
  }

  /** Whether one gets through on a straight way. Where the places beside it cannot say so for sure, what is solid itself is asked. */
  private free([ax, from, az]: P3, [bx, , bz]: P3): boolean {
    const looks = Math.ceil(Math.sqrt((bx - ax) ** 2 + (bz - az) ** 2) / LOOK_M);
    let y = from;
    for (let i = 1; i <= looks; i++) {
      const [x, z] = [ax + ((bx - ax) * i) / looks, az + ((bz - az) * i) / looks];
      const n = this.nearest(x, z);
      if (this.floor[n] === y && this.room[n]! > this.who.r + this.far(n, [x, 0, z])) continue;
      const floor = this.solid.ground(x, z, y);
      if (floor < y - DOWN_M || this.solid.inTheWay(x, floor, z, this.who)) return false;
      y = floor;
    }
    return true;
  }

  /** The way from one place to another, both with it, as its corners; null when there is none. */
  find(from: P3, to: P3, others: readonly Round[] = []): P3[] | null {
    this.search++;
    // Who stands nearer than that already may leave, and come to a place that is as near.
    const least = ([x, , z]: P3, one: Round): number => Math.sqrt((x - one.x) ** 2 + (z - one.z) ** 2) - 0.01;
    const round = others.map((one): Round => ({ ...one, r: Math.min(one.r, least(from, one), least(to, one)) }));
    round.forEach((one) => this.mark(one));

    const [many, rows] = this.many;
    const [sx, sz] = this.step;
    const across = Math.sqrt(sx * sx + sz * sz);
    this.heap.length = this.hope.length = 0;
    const place = (n: number): P3 => [this.xOf(n), this.floor[n]!, this.zOf(n)];
    for (const n of this.nextTo(from)) if (this.at(n, from[1]) < Infinity && this.free(from, place(n))) this.reach(n, this.far(n, from), -1, to);
    const ends = this.nextTo(to);
    let end = -1;
    let best = Infinity;
    while (this.heap.length) {
      const hope = this.hope[0]!;
      if (hope >= best) break;
      const n = this.take();
      if (this.left[n] === this.search) continue;
      this.left[n] = this.search;
      const sum = this.sum[n]!;
      const y = this.floor[n]!;
      if (ends.includes(n) && sum + this.far(n, to) < best && this.free(place(n), to)) [best, end] = [sum + this.far(n, to), n];
      const k = n % rows;
      const i = (n - k) / rows;
      const here = this.at(n, y);
      const [south, north] = [i > 0 ? this.at(n - rows, y) : Infinity, i < many - 1 ? this.at(n + rows, y) : Infinity];
      const [west, east] = [k > 0 ? this.at(n - 1, y) : Infinity, k < rows - 1 ? this.at(n + 1, y) : Infinity];
      const go = (m: number, there: number, metres: number): void => {
        if (there < Infinity) this.reach(m, sum + (metres * (here + there)) / 2 + Math.abs(this.floor[m]! - y) * UP, n, to);
      };
      go(n - rows, south, sx);
      go(n + rows, north, sx);
      go(n - 1, west, sz);
      go(n + 1, east, sz);
      // Not across the corner of something.
      if (south < Infinity && west < Infinity) go(n - rows - 1, this.at(n - rows - 1, y), across);
      if (south < Infinity && east < Infinity) go(n - rows + 1, this.at(n - rows + 1, y), across);
      if (north < Infinity && west < Infinity) go(n + rows - 1, this.at(n + rows - 1, y), across);
      if (north < Infinity && east < Infinity) go(n + rows + 1, this.at(n + rows + 1, y), across);
    }
    if (end < 0) return null;
    const back: number[] = [];
    for (let n = end; n >= 0; n = this.before[n]!) back.push(n);
    back.reverse();
    return this.pulled(
      [from, ...back.map(place), [to[0], this.solid.ground(to[0], to[2], this.floor[end]!), to[2]]],
      [0, ...back.map((n) => this.sum[n]!), best],
      round,
    );
  }

  /** From place to place, straight as far as that costs no more than the way that was found: looked for in steps that double, then halve. */
  private pulled(places: readonly P3[], sums: readonly number[], others: readonly Round[]): P3[] | null {
    const last = places.length - 1;
    const out = [places[0]!];
    for (let i = 0; i < last; ) {
      let [good, bad, step] = [i + 1, last + 1, 1];
      while (bad - good > 1) {
        const j = bad > last ? Math.min(last, good + step) : (good + bad) >> 1;
        if (this.straight(places[i]!, places[j]!, others) <= (sums[j]! - sums[i]!) * 1.02 + 0.02) [good, step] = [j, step * 2];
        else bad = j;
      }
      while (!this.free(places[i]!, places[good]!)) {
        if (good === i + 1) return null;
        good = (i + 1 + good) >> 1;
      }
      out.push(places[good]!);
      i = good;
    }
    return out;
  }

  /** The place of the rows before a number of metres from the edge, on one of the two axes; `last` leaves room for the next one. */
  private row = (at: number, axis: 0 | 1, last: number, round: (v: number) => number): number =>
    Math.min(this.many[axis] - last, Math.max(0, round((at - (axis ? this.area.z : this.area.x)[0]) / this.step[axis])));

  private nearest = (x: number, z: number): number => this.row(x, 0, 1, Math.round) * this.many[1] + this.row(z, 1, 1, Math.round);

  /** The four places round a point. */
  private nextTo([x, , z]: P3): number[] {
    const n = this.row(x, 0, 2, Math.floor) * this.many[1] + this.row(z, 1, 2, Math.floor);
    return [n, n + 1, n + this.many[1], n + this.many[1] + 1];
  }

  private mark({ x, z, r }: Round): void {
    const wide = Math.max(0, r) + PEOPLE_M;
    for (let i = this.row(x - wide, 0, 1, Math.ceil); i <= this.row(x + wide, 0, 1, Math.floor); i++) {
      for (let k = this.row(z - wide, 1, 1, Math.ceil); k <= this.row(z + wide, 1, 1, Math.floor); k++) {
        const n = i * this.many[1] + k;
        const far = Math.sqrt((this.xOf(n) - x) ** 2 + (this.zOf(n) - z) ** 2);
        if (far >= wide) continue;
        if (this.near[n] !== this.search) [this.near[n], this.people[n]] = [this.search, 0];
        this.people[n]! += far < r ? Infinity : (wide - far) / PEOPLE_M;
      }
    }
  }

  private far = (n: number, to: P3): number => Math.sqrt((this.xOf(n) - to[0]) ** 2 + (this.zOf(n) - to[2]) ** 2);

  /** There is a way to a place that costs so much: remember it when it is the best so far. */
  private reach(n: number, sum: number, before: number, goal: P3): void {
    if (this.left[n] === this.search || (this.seen[n] === this.search && this.sum[n]! <= sum + 1e-5)) return;
    this.seen[n] = this.search;
    this.sum[n] = sum;
    this.before[n] = before;
    let at = this.heap.length;
    const hope = this.sum[n]! + HOPE * this.far(n, goal);
    while (at > 0) {
      const up = (at - 1) >> 1;
      if (this.hope[up]! <= hope) break;
      this.heap[at] = this.heap[up]!;
      this.hope[at] = this.hope[up]!;
      at = up;
    }
    this.heap[at] = n;
    this.hope[at] = hope;
  }

  private take(): number {
    const { heap, hope } = this;
    const [first, n, key] = [heap[0]!, heap.pop()!, hope.pop()!];
    if (!heap.length) return first;
    let at = 0;
    for (;;) {
      let down = 2 * at + 1;
      if (down >= heap.length) break;
      if (down + 1 < heap.length && hope[down + 1]! < hope[down]!) down++;
      if (hope[down]! >= key) break;
      heap[at] = heap[down]!;
      hope[at] = hope[down]!;
      at = down;
    }
    heap[at] = n;
    hope[at] = key;
    return first;
  }
}
