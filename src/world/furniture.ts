import type { Rect } from '../scene/layout';
import { SHINE, Solid, type P3, type Shine } from './solid';

/** Plain things of a street, of no maker and no operator: no name, no logo, no colours of one (batch A7). Metres; the front looks to +x. */
const STEEL = '#8C9196';
const DARK = '#2F343A';
export const PALE = '#B3B1A9';
export const STONE = '#8E8B82';
const ROOF = '#B9BDBF';
const TIMBER = '#94744F';
const WARM = '#FFD9A6';
const RED = '#FF3B26';
const GREEN = '#25E06C';
const KERB = ['#B9B7AE', '#34373A'] as const;
const LEAVES = ['#4A6731', '#506E35', '#46632E'] as const;

/** A piece of the street in its own place: its parts, its panes, and the floor under each of its lamps. */
export interface Furnishing {
  solid: Solid;
  glass: Solid;
  lamps: readonly P3[];
}

/** The room that something takes, rougher than it is drawn: from the ground of the streets up to `top`. */
export interface Box extends Rect {
  top: number;
}

/** A tall lamp with one arm over the road. */
export function roadLamp(): Solid {
  return new Solid()
    .tube([0, 0, 0], [0, 1, 0], 0.17, 0.15, 8, STEEL)
    .tube([0, 1, 0], [0, 9, 0], 0.11, 0.07, 8, STEEL)
    .tube([0, 8.8, 0], [2.1, 9.4, 0], 0.055, 0.045, 6, STEEL)
    .box([1.8, 9.36, -0.17], [2.9, 9.46, 0.17], STEEL)
    .box([1.88, 9.33, -0.13], [2.82, 9.36, 0.13], WARM, SHINE.night);
}

/** A lamp for people on foot: a flat round head on a fork. */
export function lantern(): Solid {
  return new Solid()
    .tube([0, 0, 0], [0, 3.1, 0], 0.075, 0.05, 8, DARK)
    .tube([0, 3.1, 0], [-0.3, 3.75, 0], 0.03, 0.03, 5, DARK)
    .tube([0, 3.1, 0], [0.3, 3.75, 0], 0.03, 0.03, 5, DARK)
    .tube([0, 3.72, 0], [0, 3.8, 0], 0.36, 0.36, 18, WARM, SHINE.night)
    .tube([0, 3.8, 0], [0, 3.88, 0], 0.48, 0.42, 18, DARK);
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
  return new Solid().tube([0, 0, 0], [0, 3, 0], 0.06, 0.05, 8, STEEL).put(lights(0.16, 2.95, 0.12, [RED, SHINE.on], [GREEN, SHINE.out]), [0, 0, 0]);
}

/** For cars: on an arm over the road, which goes to -z. Always green, see `walkSignal`. */
export function carSignal(): Solid {
  return new Solid()
    .tube([0, 0, 0], [0, 5.9, 0], 0.11, 0.08, 8, STEEL)
    .tube([0, 5.7, 0], [0, 6, -4.4], 0.06, 0.05, 6, STEEL)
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
  for (const x of [-half, -half / 3, half / 3, half]) solid.box([x - 0.05, 0, -0.75], [x + 0.05, 2.62, -0.65], DARK);
  solid
    .block([[x0, 2.74, z1], [x1, 2.74, z1], [x1, high, z0], [x0, high, z0]], low, ROOF)
    .quad([x0, low, z0], [x1, low, z0], [x1, low, z1], [x0, low, z1], ROOF)
    .box([-half + 0.3, 2.57, 0.1], [half - 0.3, 2.6, 0.24], WARM, SHINE.night);
  for (const x of [-half * (2 / 3), 0, half * (2 / 3)]) glass.box([x - half / 3 + 0.08, 0.35, -0.715], [x + half / 3 - 0.08, 2.25, -0.695], '#A9C3C6');
  bench(solid, -0.5, -0.3, 3.8);
  solid.box([half - 0.06, 0.25, -0.6], [half + 0.06, 2.1, 0.5], DARK).box([half - 0.075, 0.45, -0.5], [half + 0.075, 1.95, 0.4], '#E9EAE6');
  // The sign for a bus stop, which looks along the road: a bus, as on any road sign, on a dark ground.
  const sign = (z0: number, y0: number, z1: number, y1: number, color: string, out: number): Solid => solid.box([-half - 1.2 - out, 2.3 + y0, 0.55 + z0], [-half - 1.2 + out, 2.3 + y1, 0.55 + z1], color);
  solid.tube([-half - 1.2, 0, 0.55], [-half - 1.2, 2.95, 0.55], 0.04, 0.04, 6, STEEL);
  sign(-0.33, 0, 0.33, 0.62, DARK, 0.045);
  sign(-0.24, 0.16, 0.24, 0.5, '#F2F3F1', 0.05);
  sign(-0.2, 0.3, 0.2, 0.43, DARK, 0.053);
  for (const z of [-0.14, 0.14]) sign(z - 0.05, 0.1, z + 0.05, 0.17, '#F2F3F1', 0.05);
  return { solid, glass };
}

/** The width of kerb stones: what lies behind them begins there, or it is painted over their tops. */
export const KERB_M = 0.22;

/** Kerb stones two metres long along a closed line, pale and dark in turns as on the traffic islands here. `line`: x, z against the clock from above; `high`: their top at x. */
export function kerb(s: Solid, line: readonly (readonly [number, number])[], low: number, high: (x: number) => number): void {
  let n = 0;
  line.forEach((from, i) => {
    const to = line[(i + 1) % line.length]!;
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const [ux, uz] = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
    const pieces = Math.max(1, Math.round(length / 2));
    for (let k = 0; k < pieces; k++) {
      const [a, b] = [(k * length) / pieces, ((k + 1) * length) / pieces];
      const at = (along: number, inwards: number, top: boolean): P3 => {
        const x = from[0] + ux * along + uz * inwards;
        return [x, top ? high(x) : low, from[1] + uz * along - ux * inwards];
      };
      const color = KERB[n++ % 2]!;
      s.quad(at(a, 0, true), at(b, 0, true), at(b, KERB_M, true), at(a, KERB_M, true), color);
      s.quad(at(a, 0, false), at(b, 0, false), at(b, 0, true), at(a, 0, true), color);
    }
  });
}

/** A clipped hedge along x between two lines, in pieces of slightly different greens. */
export function hedge(s: Solid, from: number, to: number, west: (x: number) => number, east: (x: number) => number, y: number, high: number): void {
  const count = Math.max(1, Math.round((to - from) / 2.4));
  for (let i = 0; i < count; i++) {
    const [a, b] = [from + ((to - from) * i) / count, from + ((to - from) * (i + 1)) / count];
    const top = y + high * (0.98 + ((i * 0.618) % 1) * 0.04);
    s.block([[a, top, east(a)], [b, top, east(b)], [b, top, west(b)], [a, top, west(a)]], y, LEAVES[i % 3]!, SHINE.leaf);
  }
}
