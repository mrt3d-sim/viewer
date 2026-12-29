import { Euler, MathUtils, Matrix4, SphereGeometry, TorusGeometry, Vector3 } from 'three';
import { mulberry32 } from '../crowd/mulberry32';
import { grow, inRect, type Rect } from '../scene/layout';
import type { Caster } from '../scene/thrown';
import { AT_LIFT, HOUSE_HULLS } from './entranceHouses';
import { guideStrip } from './guideStrip';
import { SHINE, Solid, type P3, type Shine } from './solid';
import { HOLES } from './surfaces';
import { busLaneAt, CROSSING, groundAt, HEDGES, kerbAt, ROAD, STOPS, WALKS } from './thamrin';
import { gustAt, GUSTS_S } from './wind';

/**
 * What wind, trees and people leave in a street: a little litter along the kerbs, under the hedges, trees and benches and beside the bins, and one plastic bag that every gust takes a little farther. Never on the
 * strips for blind people, on the crossing or in the station. Decoration, by a fixed seed: the same on every visit.
 */

/** The street bins: two drums between posts, their front to +x before they are turned. The first is full. */
export const BINS: readonly { x: number; z: number; turn: number }[] = [
  { x: -218.4, z: -20.2, turn: 180 },
  { x: -182.2, z: -26.62, turn: 90 },
  { x: -58, z: -26.62, turn: 90 },
  { x: -193.3, z: 19.4, turn: 0 },
  { x: -120, z: 26.12, turn: 270 },
];
/** Half of the room that a bin takes, to its front and to its sides, and how high it is. */
export const BIN = { half: [0.24, 0.58], high: 1 } as const;

type Kind = 'leaf' | 'paper' | 'wrapper' | 'ball' | 'cup' | 'bottle' | 'end' | 'stone';
export interface Piece {
  kind: Kind;
  at: P3;
  turn: number;
}

const boundsOf = (points: readonly P3[]): Rect => {
  const [xs, zs] = [points.map(([x]) => x), points.map(([, , z]) => z)];
  return { x: [Math.min(...xs), Math.max(...xs)], z: [Math.min(...zs), Math.max(...zs)] };
};

/** Houses at the entrances and their lift: leaves lie before them, not in them. */
export const HOUSES: readonly Rect[] = [...HOUSE_HULLS.map(boundsOf), AT_LIFT];

/** Where each piece lies; every place is an `assumption`. `trees`: x and z of each. */
export function litterPlaces(trees: readonly (readonly [number, number])[] = []): Piece[] {
  const rand = mulberry32(57);
  const some = (from: number, to: number): number => MathUtils.lerp(from, to, rand());
  const closed = [...guideStrip().map((r) => grow(r, 0.12)), ...HOUSES];
  const out: Piece[] = [];
  const drop = (kind: Kind, x: number, z: number): void => {
    const crossing = Math.abs(x - CROSSING.x) < CROSSING.half + 0.4 && z > kerbAt(-1, x) - 0.4 && z < kerbAt(1, x) + 0.4;
    if (crossing || closed.some((r) => inRect(r, x, z))) return;
    out.push({ kind, at: [x, groundAt(x, z), z], turn: rand() * 360 });
  };
  const any = (): Kind => {
    const which = rand();
    return which < 0.74 ? 'leaf' : which < 0.83 ? 'paper' : which < 0.89 ? 'wrapper' : which < 0.94 ? 'end' : which < 0.97 ? 'cup' : which < 0.985 ? 'ball' : 'bottle';
  };
  for (const side of [-1, 1] as const) {
    for (let x = ROAD.x[0] + 8; x < ROAD.x[1] - 8; x += some(3, 9)) {
      for (let n = 1 + Math.floor(3 * rand() ** 2); n > 0; n--) {
        const at = x + some(-0.6, 0.6);
        drop(any(), at, kerbAt(side, at) - side * some(0.05, 0.32));
      }
    }
    for (let x = ROAD.x[0] + 14; x < ROAD.x[1] - 8; x += some(6, 18)) drop(rand() < 0.8 ? 'leaf' : 'paper', x, busLaneAt(side, x) + side * some(0.56, 0.64));
  }
  for (const { side, x: [from, to] } of HEDGES) {
    for (let x = from; x < to; x += some(1.5, 5)) for (let n = 1 + Math.floor(3 * rand()); n > 0; n--) drop(rand() < 0.88 ? 'leaf' : any(), x + some(-0.5, 0.5), WALKS[side < 0 ? 0 : 1] - side * some(0.05, 0.35));
  }
  const round = (x: number, z: number, [from, to]: readonly [number, number], kinds: readonly Kind[]): void => {
    for (const kind of kinds) {
      const [a, r] = [some(0, 2 * Math.PI), some(from, to)];
      drop(kind, x + Math.cos(a) * r, MathUtils.clamp(z + Math.sin(a) * r, WALKS[0] + 0.06, WALKS[1] - 0.06));
    }
  };
  for (const { x, z } of BINS) round(x, z, [0.3, 1], ['end', 'end', 'end', 'end', 'leaf', 'leaf', 'paper', any(), any()]);
  round(BINS[0]!.x, BINS[0]!.z, [0.35, 0.8], ['cup', 'cup', 'bottle', 'paper', 'wrapper']);
  // Under the bench of a shelter, which stands turned round in the east.
  for (const { x, z } of STOPS) {
    const way = z < 0 ? 1 : -1;
    for (const kind of ['end', 'end', 'end', 'end', 'end', 'leaf', 'leaf', 'leaf', 'cup', 'wrapper'] as const) drop(kind, x + way * some(-2.3, 1.3), z + way * some(-0.6, 0.05));
  }
  for (const [x, z] of trees) {
    for (let n = 0; n < 7; n++) {
      const [a, r] = [some(0, 2 * Math.PI), 0.35 + 2.3 * Math.sqrt(rand())];
      drop('leaf', x + Math.cos(a) * r, z + Math.sin(a) * r);
    }
  }
  for (const { x, z, r } of HOLES) round(x, z, [0.7 * r, 2.4 * r], Array.from({ length: 18 }, () => 'stone' as const));
  return out;
}

const LEAF = ['#6B5829', '#8C7A36', '#5F6B34', '#74482A', '#A08A45'] as const;
const PAPER = ['#D8D5CB', '#C8C2B0', '#DAD9D4'] as const;
const WRAPPER = ['#A8402E', '#C08A2C', '#3C7350', '#B9BDC0'] as const;
const INSIDE = '#2A2C2D';

/** Something soft or broken: a ball whose corners are pushed in or out, `flat` as high as it is wide. It lies on the ground. */
function crumpled(r: number, flat: number, color: string, rand: () => number, shine: Shine = SHINE.litter, [round, rings] = [6, 4]): Solid {
  const ball = new SphereGeometry(r, round, rings);
  const { position } = ball.attributes;
  const p = new Vector3();
  const seed = rand() * 100;
  for (let i = 0; i < position!.count; i++) {
    p.fromBufferAttribute(position!, i);
    // By its place: the corners along the seam of the ball are there twice.
    const s = Math.sin(Math.round(p.x * 1e4) * 0.17 + Math.round(p.y * 1e4) * 0.31 + Math.round(p.z * 1e4) * 0.23 + seed) * 43758.5453;
    p.multiplyScalar(0.72 + 0.5 * (s - Math.floor(s))).setY(p.y * flat + r * flat * 0.8);
    position!.setXYZ(i, p.x, Math.max(0.002, p.y), p.z);
  }
  ball.computeVertexNormals();
  return new Solid().add(ball, color, shine);
}

/** A piece of its kind around 0, a little different each time. */
function piece(kind: Kind, rand: () => number): Solid {
  const s = new Solid();
  const of = (colors: readonly string[]): string => colors[Math.floor(rand() * colors.length)]!;
  const up = (most: number): number => 0.006 + most * rand();
  switch (kind) {
    case 'leaf': {
      const [long, wide] = [0.035 + 0.03 * rand(), 0.014 + 0.012 * rand()];
      return s.quad([-long, up(0.01), 0], [0.1 * long, up(0.02), wide], [long, up(0.015), 0], [0.1 * long, up(0.02), -wide], of(LEAF), undefined, SHINE.litter);
    }
    case 'paper':
    case 'wrapper': {
      const [long, wide] = kind === 'paper' ? [0.075 + 0.03 * rand(), 0.055] : [0.05, 0.03];
      const color = of(kind === 'paper' ? PAPER : WRAPPER);
      const fold = up(0.03);
      return s
        .quad([-long, up(0.02), wide], [0, fold, wide], [0, fold, -wide], [-long, up(0.02), -wide], color, undefined, SHINE.litter)
        .quad([0, fold, wide], [long, up(0.025), wide], [long, up(0.02), -wide], [0, fold, -wide], color, undefined, SHINE.litter);
    }
    case 'ball':
      return crumpled(0.035, 0.85, of(PAPER), rand);
    case 'cup':
      return s
        .tube([-0.055, 0.036, 0], [0.055, 0.044, 0], 0.033, 0.045, 9, '#D3D6D1', SHINE.litter)
        .tube([0.055, 0.044, 0], [0.057, 0.044, 0], 0.041, 0.041, 9, INSIDE, SHINE.litter)
        .tube([0.02, 0.04, 0], [0.13, 0.05, 0.02], 0.004, 0.004, 4, '#3E6E5A', SHINE.litter);
    case 'bottle':
      return s
        .tube([-0.1, 0.033, 0], [0.06, 0.033, 0], 0.032, 0.032, 9, '#B4C6CA', SHINE.litter)
        .tube([0.06, 0.033, 0], [0.095, 0.03, 0], 0.032, 0.013, 9, '#B4C6CA', SHINE.litter)
        .tube([0.095, 0.03, 0], [0.115, 0.03, 0], 0.015, 0.015, 7, '#3F6F9C', SHINE.litter)
        .tube([-0.045, 0.033, 0], [0.02, 0.033, 0], 0.0335, 0.0335, 9, '#7FA6B8', SHINE.litter);
    case 'end':
      return s.box([-0.014, 0.003, -0.004], [0.006, 0.011, 0.004], '#D9D6CD', SHINE.litter).box([0.006, 0.003, -0.004], [0.014, 0.011, 0.004], '#B5793F', SHINE.litter);
    case 'stone':
      return crumpled(0.01 + 0.022 * rand() ** 2, 0.7, of(['#4B4A46', '#6A675F', '#383838']), rand, SHINE.litter, [5, 3]);
  }
}

/** Two drums between posts under a bar, the front to +x. `full`: one of them is heaped. */
function bin(full: boolean): Solid {
  const s = new Solid();
  const [steel, wide] = ['#8C9196', BIN.half[1]];
  for (const z of [-wide + 0.02, 0, wide - 0.02]) s.tube([0, 0, z], [0, BIN.high - 0.02, z], 0.02, 0.02, 7, steel, SHINE.steel);
  s.tube([0, BIN.high - 0.02, -wide], [0, BIN.high - 0.02, wide], 0.02, 0.02, 7, steel, SHINE.steel);
  [['#48644E', -0.28], ['#A8853B', 0.28]].forEach(([color, z]) => {
    const at = (y: number): P3 => [0, y, z as number];
    s.tube(at(0.2), at(0.8), 0.165, 0.2, 14, color as string).tube(at(0.78), at(0.82), 0.215, 0.215, 14, color as string).tube(at(0.82), at(0.823), 0.185, 0.185, 14, INSIDE);
  });
  if (!full) return s;
  const rand = mulberry32(8);
  for (const [x, y, z, r, color] of [[0, 0.8, 0.28, 0.17, '#E3E6E4'], [0.09, 0.88, 0.2, 0.09, '#35383B'], [-0.08, 0.86, 0.36, 0.1, '#B8B2A2']] as const) s.put(crumpled(r, 0.8, color, rand, SHINE.no, [9, 6]), [x, y, z]);
  // A bag tied up beside it, for which there was no room.
  return s.put(crumpled(0.19, 0.9, '#2F3336', rand, SHINE.no, [10, 7]), [0.08, 0, 0.82]);
}

export function bins(s: Solid): void {
  BINS.forEach(({ x, z, turn }, n) => s.put(bin(n === 0), [x, groundAt(x, z), z], turn, 7 * n + 3));
}

/** All that lies about. `light`: a phone gets every second piece. `trees` as in `litterPlaces`. */
export function litter(light: boolean, trees?: readonly (readonly [number, number])[]): Solid {
  const s = new Solid();
  const rand = mulberry32(58);
  litterPlaces(trees).forEach(({ kind, at, turn }, i) => {
    if (!light || i % 2 === 0) s.put(piece(kind, rand), at, turn);
  });
  return s;
}

/** Between the rack at Entrance A and the hedge the wind turns, and takes the bag round and round. */
const ROUND = { x: -186.3, z: -25.35, long: 2.5, wide: 0.7 } as const;
const [BAG_R, BAG_FLAT, STEP_S] = [0.14, 0.35, 0.25];
/** Its middle as it lies. */
const BAG_Y = 0.8 * BAG_FLAT * BAG_R;
/** Weaker wind does not move it. */
const HOLDS = 0.4;
/** How much of its way it has gone after so many steps, from 0 to 1. */
const WAY = ((sums) => sums.map((sum) => sum / sums.at(-1)!))(
  Array.from({ length: GUSTS_S / STEP_S }, (_, i) => Math.max(0, gustAt(ROUND.x, ROUND.z, i * STEP_S) - HOLDS)).reduce<number[]>((sums, much) => [...sums, sums.at(-1)! + much], [0]),
);

/** A thin bag with the two loops one carries it by, crumpled and flat. */
export function plasticBag(): Solid {
  const [color, rand] = ['#B4BEC0', mulberry32(5)];
  const s = crumpled(BAG_R, BAG_FLAT, color, rand, SHINE.no, [12, 6]);
  for (const [z, turn] of [[-0.04, 0.3], [0.04, -0.25]] as const) s.add(new TorusGeometry(0.04, 0.016, 4, 10).rotateX(Math.PI / 2).scale(1.5, 0.25, 0.8).rotateY(turn).translate(0.15, 0.012, z), color);
  return s;
}

/** Where the bag is: `place` as it lies, `foot` on the ground under it, for its shadow. The metres it is up in the air. */
export function bagAt(seconds: number, place: Matrix4, foot: Matrix4): number {
  const now = MathUtils.euclideanModulo(seconds, GUSTS_S) / STEP_S;
  const i = Math.floor(now);
  const way = 2 * Math.PI * MathUtils.lerp(WAY[i]!, WAY[i + 1]!, now - i);
  const blows = MathUtils.smoothstep(gustAt(ROUND.x, ROUND.z, seconds), HOLDS, 1);
  const up = blows * (0.2 + 0.13 * (1 + Math.sin(way * 11)));
  // It leans later than it rises, so that no corner goes into the ground.
  const lean = 1.2 * blows ** 2;
  const [x, z] = [ROUND.x + ROUND.long * Math.cos(way), ROUND.z + ROUND.wide * Math.sin(way)];
  const y = groundAt(x, z);
  foot.makeTranslation(x, y, z);
  // It turns and tumbles about its middle, and comes down flat.
  place.makeRotationFromEuler(new Euler(lean * Math.sin(way * 9), way * 4, lean * Math.sin(way * 13), 'YXZ')).setPosition(x, y + up + BAG_Y, z).multiply(new Matrix4().makeTranslation(0, -BAG_Y, 0));
  return up;
}
export const bagCaster = (up: number): Caster => ({ low: [0, 0.12, 0.12, up + 0.2], under: up, dense: 0.55 });
