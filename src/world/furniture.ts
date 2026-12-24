import { SHINE, Solid, type P3 } from './solid';

/** Plain things of a street, of no maker and no operator: no name, no logo, no colours of one (batch A7). Metres; the front looks to +x. */
const STEEL = '#8C9196';
const DARK = '#2F343A';
export const PALE = '#B3B1A9';
export const STONE = '#8E8B82';
const ROOF = '#B9BDBF';
const DECK = '#8F8D85';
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
function lights(x: number, top: number, radius: number, ...lit: [color: string, shine: 2 | 3][]): Solid {
  const step = radius * 2.6;
  const s = new Solid().box([x - 0.12, top - step * lit.length - 0.04, -radius * 1.5], [x + 0.12, top + 0.04, radius * 1.5], DARK);
  lit.forEach(([color, shine], i) => {
    const y = top - step * (i + 0.5);
    s.tube([x + 0.1, y, 0], [x + 0.15, y, 0], radius, radius, 14, color, shine);
    s.box([x + 0.12, y + radius, -radius], [x + 0.28, y + radius + 0.02, radius], DARK);
  });
  return s;
}

/** For people on foot: red above, green below. */
export function walkSignal(): Solid {
  return new Solid().tube([0, 0, 0], [0, 3, 0], 0.06, 0.05, 8, STEEL).put(lights(0.16, 2.95, 0.12, [RED, SHINE.wait], [GREEN, SHINE.walk]), [0, 0, 0]);
}

/** For cars: on an arm over the road, which goes to -z. It is red while people walk. */
export function carSignal(): Solid {
  return new Solid()
    .tube([0, 0, 0], [0, 5.9, 0], 0.11, 0.08, 8, STEEL)
    .tube([0, 5.7, 0], [0, 6, -4.4], 0.06, 0.05, 6, STEEL)
    .put(lights(0.05, 6.3, 0.15, [RED, SHINE.walk], [GREEN, SHINE.wait]), [0, 0, -4.4])
    .put(lights(0.16, 3.6, 0.13, [RED, SHINE.walk], [GREEN, SHINE.wait]), [0, 0, 0]);
}

const BENCH_Y = 0.45;
function bench(s: Solid, x: number, z: number, length: number): void {
  for (const dz of [-0.16, 0, 0.16]) s.box([x - length / 2, BENCH_Y - 0.04, z + dz - 0.07], [x + length / 2, BENCH_Y, z + dz + 0.07], TIMBER);
  for (const dx of [-0.4, 0.4]) s.box([x + dx * length - 0.04, 0, z - 0.2], [x + dx * length + 0.04, BENCH_Y - 0.04, z + 0.2], DARK);
}

/** Of a side stop: a flat roof on posts at the back, a bench, a plain board. Its long side lies along x, the open one looks to +z. */
export function shelter(): { solid: Solid; glass: Solid } {
  const solid = new Solid();
  const glass = new Solid();
  const half = 3.2;
  for (const x of [-half, -half / 3, half / 3, half]) solid.box([x - 0.05, 0, -0.75], [x + 0.05, 2.62, -0.65], DARK);
  solid
    .block([[-half - 0.3, 2.74, 0.95], [half + 0.3, 2.74, 0.95], [half + 0.3, 2.86, -0.95], [-half - 0.3, 2.86, -0.95]], 2.6, ROOF)
    .quad([-half - 0.3, 2.6, -0.95], [half + 0.3, 2.6, -0.95], [half + 0.3, 2.6, 0.95], [-half - 0.3, 2.6, 0.95], ROOF)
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
    s.block([[a, top, east(a)], [b, top, east(b)], [b, top, west(b)], [a, top, west(a)]], y, LEAVES[i % 3]!);
  }
}

/** The stop in the middle of the road, from x0 to x1 with a ramp down to the crossing at +x: a deck at bus height under a light roof. */
export function medianStop(x0: number, x1: number, ground: number): Furnishing {
  const solid = new Solid();
  const glass = new Solid();
  const deck = ground + 0.9;
  const lamps: P3[] = [];
  solid.box([x0, ground, -2.05], [x1, deck - 0.14, 2.05], DARK).box([x0 - 0.1, deck - 0.14, -2.45], [x1, deck, 2.45], DECK);
  for (const z of [-2.2, 2.2]) solid.box([x0, deck, z - 0.15], [x1, deck + 0.012, z + 0.15], '#E3BC55');
  solid.block([[x1, deck, 1.5], [x1 + 8, ground + 0.03, 1.5], [x1 + 8, ground + 0.03, -1.5], [x1, deck, -1.5]], ground, DECK);
  for (const z of [-1.45, 1.45]) {
    for (let i = 0; i <= 4; i++) solid.tube([x1 + i * 2, deck - (i / 4) * 0.87, z], [x1 + i * 2, deck - (i / 4) * 0.87 + 1, z], 0.025, 0.025, 5, STEEL);
    for (const up of [0.5, 1]) solid.tube([x1, deck + up, z], [x1 + 8, ground + 0.03 + up, z], 0.03, 0.03, 5, STEEL);
  }
  const bays = Math.round((x1 - x0 - 2) / 5.6);
  const bay = (x1 - x0 - 2) / bays;
  const post = (i: number): number => x0 + 1 + i * bay;
  for (let i = 0; i <= bays; i++) for (const z of [-1.95, 1.95]) solid.box([post(i) - 0.07, deck, z - 0.07], [post(i) + 0.07, deck + 3.25, z + 0.07], '#C9CCCC');
  for (let i = 0; i < bays; i++) {
    const [a, b] = [post(i) + 0.12, post(i + 1) - 0.12];
    // Every third bay is where the doors of a bus come to stand.
    if (i % 3 !== 1) {
      for (const z of [-1.95, 1.95]) {
        glass.box([a, deck + 0.12, z - 0.012], [b, deck + 2.05, z + 0.012], '#A9C3C6');
        solid.box([a, deck + 2.05, z - 0.03], [b, deck + 2.11, z + 0.03], STEEL);
      }
    }
    if (i % 3 === 0) {
      const seat = new Solid();
      bench(seat, 0, 0, bay - 1.8);
      solid.put(seat, [(a + b) / 2, deck, 0]);
    }
    if (i % 3 === 2) solid.box([(a + b) / 2 - 0.9, deck + 0.3, -0.06], [(a + b) / 2 + 0.9, deck + 2, 0.06], DARK).box([(a + b) / 2 - 0.8, deck + 0.45, -0.075], [(a + b) / 2 + 0.8, deck + 1.9, 0.075], '#E9EAE6');
    for (const z of [-0.95, 0.95]) solid.box([a + 0.5, deck + 3.2, z - 0.07], [b - 0.5, deck + 3.235, z + 0.07], WARM, SHINE.night);
    lamps.push([(a + b) / 2, deck, 0]);
  }
  // The roof: over each bay two leaves that fall to the middle, where the rain runs off. A gap between the bays lets the sky in.
  const y = (z: number): number => deck + 3.4 + Math.abs(z) * 0.13;
  for (let i = 0; i < bays; i++) {
    const [a, b] = [post(i) - (i === 0 ? 1.8 : -0.09), post(i + 1) + (i === bays - 1 ? 1.4 : -0.09)];
    for (const side of [-1, 1]) {
      const [front, back] = side > 0 ? [3.1, 0.04] : [-0.04, -3.1];
      solid.quad([a, y(front), front], [b, y(front), front], [b, y(back), back], [a, y(back), back], ROOF);
      solid.quad([a, y(back) - 0.13, back], [b, y(back) - 0.13, back], [b, y(front) - 0.13, front], [a, y(front) - 0.13, front], '#9DA1A2');
      for (const [z, turn] of [[front, 1], [back, -1]] as const) {
        const [from, to] = turn > 0 ? [a, b] : [b, a];
        solid.quad([from, y(z) - 0.13, z], [to, y(z) - 0.13, z], [to, y(z), z], [from, y(z), z], '#CDD0D0');
      }
      for (const [x, turn] of [[b, 1], [a, -1]] as const) {
        const [from, to] = turn > 0 ? [front, back] : [back, front];
        solid.quad([x, y(from) - 0.13, from], [x, y(to) - 0.13, to], [x, y(to), to], [x, y(from), from], '#CDD0D0');
      }
    }
  }
  return { solid, glass, lamps };
}
