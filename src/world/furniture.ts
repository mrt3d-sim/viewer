import { Color, MathUtils, Vector3, type Matrix4 } from 'three';
import type { Rect } from '../scene/layout';
import { placing, SHINE, Solid, tone, uneven, type P3, type Shine } from './solid';

/** Plain things of a street, of no maker and no operator: no name, no logo, no colours of one (batch A7). Metres; the front looks to +x. */
const STEEL = '#8C9196';
const DARK = '#2F343A';
export const PALE = '#B3B1A9';
export const STONE = '#8E8B82';
/** The strips for blind people. */
export const TACTILE = '#CDA648';
const ROOF = '#B9BDBF';
const TIMBER = '#94744F';
const WARM = '#FFD9A6';
const RED = '#FF3B26';
const GREEN = '#25E06C';
const KERB = ['#B9B7AE', '#34373A'] as const;
/** Under the leaves of a clipped plant, where it is dark. */
export const INSIDE = ['#1D2913', '#202D15', '#1B2611'] as const;
const SOIL = '#3A3128';

/** A piece of the street in its own place: its parts, its panes, and the floor under each of its lamps. */
export interface Furnishing {
  solid: Solid;
  glass: Solid;
  lamps: readonly P3[];
  /** Where strips of leaves lie on its hedges. */
  leaves?: readonly Matrix4[];
}

/** The room that something takes, rougher than it is drawn: from the ground of the streets up to `top`. */
export interface Box extends Rect {
  top: number;
}

const toned = (color: string, n: number): string => `#${new Color(color).multiplyScalar(tone(n)).getHexString()}`;

/** A tall lamp with one arm over the road. `light`: for a phone, with fewer sides. */
export function roadLamp(light = false): Solid {
  const sides = light ? 5 : 8;
  return new Solid()
    .tube([0, 0, 0], [0, 1, 0], 0.17, 0.15, sides, STEEL, SHINE.steel)
    .tube([0, 1, 0], [0, 9, 0], 0.11, 0.07, sides, STEEL, SHINE.steel)
    .tube([0, 8.8, 0], [2.1, 9.4, 0], 0.055, 0.045, sides - 2, STEEL, SHINE.steel)
    .box([1.8, 9.36, -0.17], [2.9, 9.46, 0.17], STEEL)
    .box([1.88, 9.33, -0.13], [2.82, 9.36, 0.13], WARM, SHINE.night);
}

/** A lamp for people on foot: a flat round head on a fork. `light` as above. */
export function lantern(light = false): Solid {
  const [post, arm, head] = light ? [5, 3, 10] : [8, 5, 18];
  return new Solid()
    .tube([0, 0, 0], [0, 3.1, 0], 0.075, 0.05, post, DARK, SHINE.steel)
    .tube([0, 3.1, 0], [-0.3, 3.75, 0], 0.03, 0.03, arm, DARK, SHINE.steel)
    .tube([0, 3.1, 0], [0.3, 3.75, 0], 0.03, 0.03, arm, DARK, SHINE.steel)
    .tube([0, 3.72, 0], [0, 3.8, 0], 0.36, 0.36, head, WARM, SHINE.night)
    .tube([0, 3.8, 0], [0, 3.88, 0], 0.48, 0.42, head, DARK);
}

/** Lights above one another in a dark box, top first; they look to +x. */
function lights(x: number, top: number, radius: number, ...lit: [color: string, shine: Shine][]): Solid {
  const step = radius * 2.6;
  const s = new Solid().box([x - 0.12, top - step * lit.length - 0.04, -radius * 1.5], [x + 0.12, top + 0.04, radius * 1.5], DARK);
  lit.forEach(([color, shine], i) => {
    const y = top - step * (i + 0.5);
    s.tube([x + 0.1, y, 0], [x + 0.15, y, 0], radius, radius, 14, color, shine);
    s.box([x + 0.12, y + radius, -radius], [x + 0.28, y + radius + 0.02, radius], DARK);
  });
  return s;
}

/** For people on foot: red above, green below. They ask for green with a button, and nobody walks in the model: it is always red (owner, 681). */
export function walkSignal(): Solid {
  return new Solid().tube([0, 0, 0], [0, 3, 0], 0.06, 0.05, 8, STEEL, SHINE.steel).put(lights(0.16, 2.95, 0.12, [RED, SHINE.on], [GREEN, SHINE.out]), [0, 0, 0]);
}

/** For cars: on an arm over the road, which goes to -z. Always green, see `walkSignal`. */
export function carSignal(): Solid {
  return new Solid()
    .tube([0, 0, 0], [0, 5.9, 0], 0.11, 0.08, 8, STEEL, SHINE.steel)
    .tube([0, 5.7, 0], [0, 6, -4.4], 0.06, 0.05, 6, STEEL, SHINE.steel)
    .put(lights(0.05, 6.3, 0.15, [RED, SHINE.out], [GREEN, SHINE.on]), [0, 0, -4.4])
    .put(lights(0.16, 3.6, 0.13, [RED, SHINE.out], [GREEN, SHINE.on]), [0, 0, 0]);
}

const BENCH_Y = 0.45;
function bench(s: Solid, x: number, z: number, length: number): void {
  for (const dz of [-0.16, 0, 0.16]) s.box([x - length / 2, BENCH_Y - 0.04, z + dz - 0.07], [x + length / 2, BENCH_Y, z + dz + 0.07], TIMBER);
  for (const dx of [-0.4, 0.4]) s.box([x + dx * length - 0.04, 0, z - 0.2], [x + dx * length + 0.04, BENCH_Y - 0.04, z + 0.2], DARK);
}

/** Round the middle of a shelter, over the pavement. */
export const SHELTER_ROOF = { x: [-3.5, 3.5], y: [2.6, 2.86], z: [-0.95, 0.95] } as const;
/** The board of its sign, on a post beside the roof. */
export const SHELTER_SIGN = { x: [-4.45, -4.35], y: [2.3, 2.92], z: [0.22, 0.88] } as const;

/** Of a side stop: a flat roof on posts at the back, a bench, a plain board. Its long side lies along x, the open one looks to +z. */
export function shelter(): { solid: Solid; glass: Solid } {
  const solid = new Solid();
  const glass = new Solid();
  const half = 3.2;
  const { x: [x0, x1], y: [low, high], z: [z0, z1] } = SHELTER_ROOF;
  for (const x of [-half, -half / 3, half / 3, half]) solid.box([x - 0.05, 0, -0.75], [x + 0.05, 2.62, -0.65], DARK, SHINE.steel);
  solid
    .block([[x0, 2.74, z1], [x1, 2.74, z1], [x1, high, z0], [x0, high, z0]], low, ROOF)
    .quad([x0, low, z0], [x1, low, z0], [x1, low, z1], [x0, low, z1], ROOF)
    .box([-half + 0.3, 2.57, 0.1], [half - 0.3, 2.6, 0.24], WARM, SHINE.night);
  for (const x of [-half * (2 / 3), 0, half * (2 / 3)]) glass.box([x - half / 3 + 0.08, 0.35, -0.715], [x + half / 3 - 0.08, 2.25, -0.695], '#A9C3C6');
  bench(solid, -0.5, -0.3, 3.8);
  solid.box([half - 0.06, 0.25, -0.6], [half + 0.06, 2.1, 0.5], DARK).box([half - 0.075, 0.45, -0.5], [half + 0.075, 1.95, 0.4], '#E9EAE6');
  // The sign for a bus stop, which looks along the road: a bus, as on any road sign, on a dark ground.
  const sign = (z0: number, y0: number, z1: number, y1: number, color: string, out: number): Solid => solid.box([-half - 1.2 - out, 2.3 + y0, 0.55 + z0], [-half - 1.2 + out, 2.3 + y1, 0.55 + z1], color);
  solid.tube([-half - 1.2, 0, 0.55], [-half - 1.2, 2.95, 0.55], 0.04, 0.04, 6, STEEL, SHINE.steel);
  sign(-0.33, 0, 0.33, 0.62, DARK, 0.045);
  sign(-0.24, 0.16, 0.24, 0.5, '#F2F3F1', 0.05);
  sign(-0.2, 0.3, 0.2, 0.43, DARK, 0.053);
  for (const z of [-0.14, 0.14]) sign(z - 0.05, 0.1, z + 0.05, 0.17, '#F2F3F1', 0.05);
  return { solid, glass };
}

/** The width of kerb stones: what lies behind them begins there, or it is painted over their tops. */
export const KERB_M = 0.22;

/** One stone of a row: from `a` to `b` along the edge that one sees, `deep` to its left, down to `low`; that edge lies `drop` lower than the one behind it. Each lies a little out of line, up to 1.5 cm and 0.7 degrees. */
function stone(s: Solid, [ax, ay, az]: P3, [bx, by, bz]: P3, deep: number, low: number, color: string, n: number, drop: number): void {
  const length = Math.hypot(bx - ax, bz - az);
  const [ux, uz] = [(bx - ax) / length, (bz - az) / length];
  const [out, turn, up] = [0.02 * uneven(n, 1), 0.02 * uneven(n, 2), 0.012 * (uneven(n, 3) + 0.5)];
  // The joint between two.
  const at = (along: number, inwards: number, y: number): P3 => [ax + ux * along + uz * inwards, y + up, az + uz * along - ux * inwards];
  const [from, to] = [0.004, length - 0.004];
  s.block([at(from, out + turn / 2, ay - drop), at(to, out - turn / 2, by - drop), at(to, deep, by), at(from, deep, ay)], low, toned(color, n), SHINE.stone);
}

/** A row of kerb stones, each a metre long, or `piece` metres. `line`: x, z against the clock from above, `closed` or not; `high`: their top at x; `colors` in turns; `drop`: so much they slope, for cars. */
export function kerb(s: Solid, line: readonly (readonly [number, number])[], low: number, high: (x: number) => number, { colors = KERB as readonly string[], deep = KERB_M, piece = 1, closed = true, drop = 0 } = {}): void {
  let n = 0;
  line.slice(closed ? 0 : 1).forEach((_, i) => {
    const [from, to] = [line[i]!, line[(i + 1) % line.length]!];
    const pieces = Math.max(1, Math.round(Math.hypot(to[0] - from[0], to[1] - from[1]) / piece));
    const at = (k: number): P3 => {
      const x = from[0] + ((to[0] - from[0]) * k) / pieces;
      return [x, high(x), from[1] + ((to[1] - from[1]) * k) / pieces];
    };
    for (let k = 0; k < pieces; k++) stone(s, at(k), at(k + 1), deep, low, colors[n % colors.length]!, n++ + Math.round(line[0]![0]), drop);
  });
}

/** A concrete barrier from one place to another along the road, its upper part painted yellow. The n-th of a row stands up to 1.5 cm out of line and 0.7 degrees askew. */
export function barrier(s: Solid, from: P3, to: P3, n: number): void {
  const [out, turn, up] = [0.02 * uneven(n, 1), 0.014 * uneven(n, 2), 0.01 * uneven(n, 3)];
  const [grey, yellow] = ['#9A9891', '#D9A824'].map((color) => toned(color, n)) as [string, string];
  /** Its outline from the foot to the top, half its width at each height. */
  const [foot, waist, top] = [[0, 0.25], [0.58, 0.13], [0.75, 0.085]] as const;
  const at = (end: 0 | 1, [y, half]: readonly [number, number], side: number): P3 => {
    const p = end ? to : from;
    return [p[0] + (end ? -0.02 : 0.02), p[1] + y + (y && up), p[2] + side * half + out + (end ? turn : -turn)];
  };
  for (const side of [1, -1] as const) {
    const [a, b] = side > 0 ? ([0, 1] as const) : ([1, 0] as const);
    s.quad(at(a, foot, side), at(b, foot, side), at(b, waist, side), at(a, waist, side), grey, undefined, SHINE.stone);
    s.quad(at(a, waist, side), at(b, waist, side), at(b, top, side), at(a, top, side), yellow, undefined, SHINE.stone);
    const end = side > 0 ? 1 : 0;
    s.quad(at(end, foot, side), at(end, foot, -side), at(end, waist, -side), at(end, waist, side), grey, undefined, SHINE.stone);
    s.quad(at(end, waist, side), at(end, waist, -side), at(end, top, -side), at(end, top, side), yellow, undefined, SHINE.stone);
  }
  s.quad(at(0, top, 1), at(1, top, 1), at(1, top, -1), at(0, top, -1), yellow, undefined, SHINE.stone);
}

/** What fills a planter: half as long and as wide as this, from its soil up to its top. */
export const PLANT = { long: 1.05, wide: 0.17, soil: 0.36, top: 0.68 } as const;
/** Somebody has pushed the n-th planter a little, by up to 3 degrees. */
const pushed = ([x, y, z]: P3, n: number): [P3, degrees: number] => [[x + 0.03 * uneven(n, 1), y, z + 0.03 * uneven(n, 2)], 5 * uneven(n, 3)];
/** How high the plant in it has grown. */
const grown = (n: number): number => PLANT.top + 0.08 * uneven(n, 5);

/** A low trough with a clipped plant in it, `long` metres along x round its middle. */
export function planter(s: Solid, at: P3, long: number, n: number): void {
  const one = new Solid();
  const half = long / 2;
  const top = (l: number, w: number, high: number): [P3, P3, P3, P3] => [[-l, high, w], [l, high, w], [l, high, -w], [-l, high, -w]];
  one.block(top(half, 0.24, 0.42), 0, toned('#C9C7BF', n), SHINE.stone);
  one.quad(...top(half - 0.03, 0.21, 0.43), SOIL, undefined, SHINE.leaf);
  // Well behind its leaves, or one sees a box.
  one.block(top(PLANT.long - 0.1, PLANT.wide - 0.09, grown(n) - 0.1), PLANT.soil, INSIDE[n & 1]!, SHINE.leaf);
  s.put(one, ...pushed(at, n));
}
/** Where the leaves of that plant are: its top. */
export function plantIn(at: P3, n: number): Matrix4 {
  const [[x, y, z], degrees] = pushed(at, n);
  // Every second one the other way round, so that nobody sees the same leaves twice.
  return placing(x, y + grown(n), z, degrees + (n & 1) * 180);
}

/** One piece of the leaves on a hedge: how long, how far down from its top, and half as wide as this. */
export const STRIP = { long: 2, high: 1.15, half: 0.55 } as const;
/** So far behind its leaves the hedge itself ends. */
const BEHIND = 0.1;

/** A clipped hedge along x between two lines, in pieces of slightly different greens. Its leaves lie on it in strips, which hang no lower than it stands. */
export function hedge(s: Solid, from: number, to: number, west: (x: number) => number, east: (x: number) => number, y: number, high: number): Matrix4[] {
  const count = Math.max(1, Math.round((to - from) / STRIP.long));
  const low = Math.min(1, high / STRIP.high);
  // Leaves at both ends too: strips across the hedge, most of them inside.
  const across = [from, to].flatMap((x, i) => {
    const wide = east(x) - west(x);
    const n = Math.max(1, Math.round(wide / STRIP.long));
    return Array.from({ length: n }, (_, k) => placing(x + (i ? -1 : 1) * 0.3 * STRIP.half, y + high, west(x) + ((k + 0.5) / n) * wide, 90 + (k % 2) * 180).scale(new Vector3(wide / n / STRIP.long, low, 0.3)));
  });
  return Array.from({ length: count }, (_, i) => {
    const [a, b] = [from + ((to - from) * i) / count, from + ((to - from) * (i + 1)) / count];
    const top = y + high * (0.98 + ((i * 0.618) % 1) * 0.04);
    const [u, v, down] = [i ? a : a + BEHIND, i < count - 1 ? b : b - BEHIND, top - BEHIND];
    s.block([[u, down, east(u) - BEHIND], [v, down, east(v) - BEHIND], [v, down, west(v) + BEHIND], [u, down, west(u) + BEHIND]], y, INSIDE[i % 3]!, SHINE.leaf);
    const wide = (east(a) + east(b) - west(a) - west(b)) / 2;
    const rows = Math.max(1, Math.round(wide / (2 * STRIP.half)));
    return Array.from({ length: rows }, (_, row) => {
      const [za, zb] = [a, b].map((x) => MathUtils.lerp(west(x), east(x), (row + 0.5) / rows)) as [number, number];
      // Every second one the other way round, so that nobody sees the same leaves twice.
      const degrees = MathUtils.radToDeg(Math.atan2(zb - za, b - a)) + ((i + row) % 2) * 180;
      return placing((a + b) / 2, top, (za + zb) / 2, degrees).scale(new Vector3((b - a) / STRIP.long, low, wide / rows / (2 * STRIP.half)));
    });
  }).flat().concat(across);
}
