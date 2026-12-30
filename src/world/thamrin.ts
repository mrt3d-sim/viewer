import { MathUtils, Vector2, type Matrix4 } from 'three';
import { facilityRect, WELLS, type Rect } from '../scene/layout';
import { barrier, hedge, kerb, KERB_M, planter, plantIn, STONE } from './furniture';
import type { P3, Solid } from './solid';
import { SURFACE, type Surface } from './surfaces';

/** The street over the station. It is not in the data, because it has heights: road, pavement and median over the ground of the streets round it. */
export const ROAD = { x: [-296, 100], y: 0.2 } as const;
export const PAVEMENT_Y = 0.35;
export const MEDIAN_Y = 0.42;
export const ENTRANCE_Y = 0.8;
/** At both ends it comes down to the streets of the map. */
export const RAMP_M = 6;
/** Along it: x, then z of the edges of the median and of the kerbs, west before east, and how wide a bus lane is; straight in between. Its ends meet the roads of the map. */
const SECTIONS = [
  [-296, -3.2, 2.5, -16.3, 18, 3.6],
  [-275, -2.9, 2.1, -18.4, 17.6, 3.9],
  // The map narrows from -122 to -100 with a bend at each end; bent in two steps, the row of barriers has no kink.
  [-126, -2.9, 2.1, -18.4, 17.6, 3.9],
  [-118, -2.7, 1.9, -18.4, 17.6, 3.9],
  [-104, -2, 1.2, -18.4, 17.6, 3.9],
  [-96, -1.8, 1, -18.4, 17.6, 3.9],
  [60, -1.8, 1, -18.4, 17.6, 3.9],
  [100, -3.6, 4.3, -16.1, 16.6, 3.6],
] as const;
/** Where the pavements end, west and east. */
export const WALKS = [-27, 26.5] as const;
/** People cross here, on the level through the bus station: the middle, and half the gap in the barriers and in the median. */
export const CROSSING = { x: -189, half: 3 } as const;

/** The width of the kerb stones of the pavements: what lies behind them begins there. */
export const EDGE_M = 0.3;

/** From the edge of the bus lane outwards: the barriers that close it off, the line beside them. */
const BARRIER = { x: [-285, 95], out: 0.25, piece: 1.2 } as const;
/** From the kerb inwards: the cycle lane, the planters that close it off. */
const CYCLE_LANE_M = 1.6;
const PLANTERS = { x: [-246, 50], in: CYCLE_LANE_M + 0.2, piece: 3 } as const;
/** The middle of the shelters of the side stops, west and east, and how far on both sides of them people get to the bus. */
export const STOPS = [{ x: -222.5, z: -21.3 }, { x: -198.5, z: 20.5 }] as const;
const STOP_M = 5.5;
/** Driveways over the pavements to what lies behind them (`forecourts.ts`): the middle and half the width of each (`assumption`). The kerb slopes there, and the planters leave room. */
export const GATES = [
  { side: 1, x: -254.2, half: 3.2 },
  { side: 1, x: -158.5, half: 3.2 },
  { side: 1, x: -107, half: 2.2 },
  { side: 1, x: 79, half: 3.5 },
  { side: -1, x: -107, half: 2.2 },
  { side: -1, x: 50.5, half: 3.2 },
] as const;
const gatesOf = (side: Side): [number, number][] => GATES.filter((gate) => gate.side === side).map(({ x, half }) => [x - half, x + half]);

export const ASPHALT = '#3C3D40';
const CONCRETE = '#8B8A84';
const DRIVEWAY = '#75736C';
const CYCLE = '#2F6F4A';
export const PAVING = '#55534E';
export const GRASS = '#425C26';
const MEDIAN = '#69665F';
const SOIL = '#4F4A3E';
export const PAINT = '#DEDCD2';

type Side = -1 | 1;
const SIDES = [-1, 1] as const;

function sectionAt(column: 1 | 2 | 3 | 4 | 5, x: number): number {
  const i = SECTIONS.findIndex(([to], n) => n > 0 && x <= to);
  const [a, b] = [SECTIONS.at(i - 1)!, SECTIONS.at(i)!];
  return MathUtils.mapLinear(x, a[0], b[0], a[column], b[column]);
}
export const medianAt = (side: Side, x: number): number => sectionAt(side < 0 ? 1 : 2, x);
export const kerbAt = (side: Side, x: number): number => sectionAt(side < 0 ? 3 : 4, x);
/** The outer edge of the bus lane. */
export const busLaneAt = (side: Side, x: number): number => medianAt(side, x) + side * sectionAt(5, x);

/** 0 at the ends of the road, 1 where it has its height. */
const rise = (x: number): number => MathUtils.clamp(Math.min(x - ROAD.x[0], ROAD.x[1] - x) / RAMP_M, 0, 1);
const roadY = (x: number): number => ROAD.y * rise(x);
const pavementY = (x: number): number => PAVEMENT_Y * rise(x);
const medianY = (x: number): number => MEDIAN_Y - ROAD.y + roadY(x);

/** Height of what lies under a place of this street, over the ground of the streets. Behind the pavements: `heightAt` in `forecourts.ts`. */
export function groundAt(x: number, z: number): number {
  if (x <= ROAD.x[0] || x >= ROAD.x[1] || z < WALKS[0] || z > WALKS[1]) return 0;
  if (z < kerbAt(-1, x) || z > kerbAt(1, x)) return pavementY(x);
  const onMedian = z > medianAt(-1, x) && z < medianAt(1, x) && Math.abs(x - CROSSING.x) > CROSSING.half;
  return onMedian ? medianY(x) : roadY(x);
}

/** A flat piece of the street: its outline and holes as x and −z, and its height at x and z. */
export interface Flat {
  color: string;
  /** Without one it is plain. */
  surface?: Surface;
  rings: Vector2[][];
  y(x: number, z: number): number;
}

const BREAKS = [ROAD.x[0], ROAD.x[0] + RAMP_M, ...SECTIONS.slice(1, -1).map(([x]) => x), ROAD.x[1] - RAMP_M, ROAD.x[1]];
/** From x to x, in pieces that are each flat and straight. */
function pieces(from: number, to: number): [number, number][] {
  const xs = [from, ...BREAKS.filter((x) => x > from && x < to), to];
  return xs.slice(1).map((x, i) => [xs[i]!, x]);
}
export const box = ({ x: [x0, x1], z: [z0, z1] }: Rect): Vector2[] => [new Vector2(x0, -z0), new Vector2(x1, -z0), new Vector2(x1, -z1), new Vector2(x0, -z1)];

/** Along the road between two lines. */
function strip(from: number, to: number, near: (x: number) => number, far: (x: number) => number, color: string, y: (x: number) => number, surface?: Surface): Flat[] {
  return pieces(from, to).map(([a, b]) => ({ color, surface, y, rings: [[new Vector2(a, -near(a)), new Vector2(b, -near(b)), new Vector2(b, -far(b)), new Vector2(a, -far(a))]] }));
}

/** What comes up through the street: stairs, escalators, lifts. */
export const OPENINGS: readonly Rect[] = [...WELLS, facilityRect('LFT-2'), facilityRect('LFT-3')];

/** From x to x without what lies in between. */
function without([from, to]: readonly [number, number], gaps: readonly (readonly [number, number])[]): [number, number][] {
  const out: [number, number][] = [];
  let at = from;
  for (const [a, b] of [...gaps].sort((p, q) => p[0] - q[0])) {
    if (a > at) out.push([at, Math.min(a, to)]);
    at = Math.max(at, b);
  }
  if (at < to) out.push([at, to]);
  return out;
}
const GAP = [CROSSING.x - CROSSING.half, CROSSING.x + CROSSING.half] as const;

/** Decks and paint of the street, in the order they are painted. */
export function thamrinFlats(): Flat[] {
  const [south, north] = ROAD.x;
  const out: Flat[] = [];
  const bar = (x: readonly [number, number], z: readonly [number, number], color: string, surface?: Surface): number => out.push({ color, surface, y: roadY, rings: [box({ x: [...x], z: [...z] })] });
  for (const side of SIDES) {
    const median = (add: number) => (x: number): number => medianAt(side, x) + side * add;
    const kerbs = (add: number) => (x: number): number => kerbAt(side, x) + side * add;
    const busLane = (add: number) => (x: number): number => busLaneAt(side, x) + side * add;
    // Edge to edge with the lanes beside it, not under them: each layer costs its light.
    out.push(...strip(south, north, busLane(0), kerbs(-CYCLE_LANE_M), ASPHALT, roadY, SURFACE.asphalt));
    out.push(...strip(south, north, median(0), busLane(0), CONCRETE, roadY, SURFACE.concrete));
    out.push(...strip(south, north, kerbs(-CYCLE_LANE_M), kerbs(0), CYCLE, roadY, SURFACE.worn));

    const edge = side < 0 ? WALKS[0] : WALKS[1];
    for (const [a, b] of [[south, south + RAMP_M], [south + RAMP_M, north - RAMP_M], [north - RAMP_M, north]] as const) {
      const line = [...pieces(a, b).map(([x]) => x), b].map((x) => new Vector2(x, -kerbs(EDGE_M)(x)));
      // Cut off at the edge of the pavement: a hole that crosses its outline spoils the triangles of the whole piece.
      const holes = OPENINGS.filter(({ x, z }) => x[0] > a && x[1] < b && z[0] * side > 0 && z[1] * side > 0 && z[1] > WALKS[0] && z[0] < WALKS[1]).map(({ x, z }) => box({ x, z: [Math.max(z[0], WALKS[0]), Math.min(z[1], WALKS[1])] }));
      out.push({ color: PAVING, surface: SURFACE.slabs, y: pavementY, rings: [[...line, new Vector2(b, -edge), new Vector2(a, -edge)], ...holes] });
    }
    for (const [a, b] of gatesOf(side)) out.push(...strip(a, b, kerbs(EDGE_M), () => edge, DRIVEWAY, pavementY, SURFACE.concrete));

    // Paint: beside the barriers and the cycle lane, between three lanes, before the lights.
    const [inner, outer] = [busLane(0.75), kerbs(-CYCLE_LANE_M - 0.45)];
    for (const x of without(BARRIER.x, [GAP])) out.push(...strip(...x, busLane(0.65), inner, PAINT, roadY, SURFACE.paint));
    out.push(...strip(south + RAMP_M, north - RAMP_M, kerbs(-CYCLE_LANE_M), kerbs(-CYCLE_LANE_M + 0.12), PAINT, roadY, SURFACE.paint));
    for (let x = south + 8; x < north - 8; x += 8) {
      if (x + 3 > GAP[0] - 3 && x < GAP[1] + 3) continue;
      for (const k of [1 / 3, 2 / 3]) {
        const lane = (at: number): number => MathUtils.lerp(inner(at), outer(at), k);
        out.push(...strip(x, x + 3, (at) => lane(at) - 0.06, (at) => lane(at) + 0.06, PAINT, roadY, SURFACE.paint));
      }
    }
    const stop = CROSSING.x + side * 5.4;
    const [a, b] = [median(0.3)(stop), kerbs(-0.2)(stop)];
    bar([stop - 0.18, stop + 0.18], [Math.min(a, b), Math.max(a, b)], PAINT, SURFACE.paint);
  }
  // The crossing goes through the median, on the level of the road.
  bar(GAP, [medianAt(-1, CROSSING.x), medianAt(1, CROSSING.x)], MEDIAN, SURFACE.concrete);
  const [west, east] = [kerbAt(-1, CROSSING.x), kerbAt(1, CROSSING.x)];
  for (let z = west + 0.75; z < east - 0.5; z++) {
    if (z + 0.5 > medianAt(-1, CROSSING.x) && z < medianAt(1, CROSSING.x)) continue;
    bar([CROSSING.x - 1.5, CROSSING.x + 1.5], [z, z + 0.5], PAINT, SURFACE.paint);
  }
  for (const x of [-2.4, 2.4]) for (const [a, b] of [[west, medianAt(-1, CROSSING.x)], [medianAt(1, CROSSING.x), east]] as const) bar([CROSSING.x + x - 0.08, CROSSING.x + x + 0.08], [a, b], PAINT, SURFACE.paint);
  for (const { outline, soil } of medians()) {
    const xs = outline.map(([x]) => x);
    const [a, b] = [Math.min(...xs), Math.max(...xs)];
    const holes = OPENINGS.filter(({ x, z }) => x[0] > a && x[1] < b && z[0] < 3 && z[1] > -3).map(box);
    out.push({ color: soil ? SOIL : MEDIAN, surface: soil ? SURFACE.plain : SURFACE.concrete, y: (x) => medianY(x) - 0.01, rings: [outline.map(([x, z]) => new Vector2(x, -z)), ...holes] });
  }
  return out;
}

/** South of the road the median widens to the island where the two directions part (its corners are the map's). */
export const ISLAND: readonly [number, number][] = [[-302.1, -3.4], [-313.4, -6.1], [-323.1, -10.9], [-323.9, -10.7], [-324.3, -9.9], [-323.8, -0.6], [-324.6, 8.3], [-325.5, 12.5], [-324.9, 13.5], [-324.1, 13.4], [-317.9, 9.5], [-308.6, 4.3], [-301.7, 2.7]];

/** Beside it, between the bus lane and the other lanes to the south (the map's too). */
export const DIVIDER: readonly [number, number][] = [[-296.2, 7], [-297.1, 6.2], [-301, 6.2], [-307.6, 7.8], [-316.1, 12.6], [-325.9, 18.9], [-328.1, 20.9], [-328.4, 22.8], [-327.8, 23.3], [-327.1, 23.2], [-310.9, 13.4], [-301.8, 9.1], [-296.7, 8]];

/** Between two places: against the clock from above. `less`: so much narrower on both sides. */
function medianLine(from: number, to: number, less = 0): [number, number][] {
  const xs = [...pieces(from, to).map(([x]) => x), to];
  return [...xs.map((x): [number, number] => [x, medianAt(1, x) - less]), ...xs.reverse().map((x): [number, number] => [x, medianAt(-1, x) + less])];
}

/** A closed line, against the clock from above, moved inwards by the width of its kerb stones. */
function behindKerb(line: readonly (readonly [number, number])[]): [number, number][] {
  const inwards = ([ax, az]: readonly [number, number], [bx, bz]: readonly [number, number]): Vector2 => new Vector2(bz - az, ax - bx).normalize();
  return line.map((at, i) => {
    const [a, b] = [inwards(line.at(i - 1)!, at), inwards(at, line[(i + 1) % line.length]!)];
    const { x, y: z } = a.clone().add(b).multiplyScalar(KERB_M / (1 + a.dot(b)));
    return [at[0] + x, at[1] + z];
  });
}

/** The median in pieces that are each flat: paved round the bus station and Entrance C, planted elsewhere. */
function medians(): { outline: [number, number][]; soil: boolean }[] {
  const [south, north] = ROAD.x;
  return [
    // It goes on into the median: there it has no kerb.
    { outline: behindKerb([...ISLAND, [south, medianAt(1, south)], [south, medianAt(-1, south)]]).map(([x, z]) => [x > south - 1 ? south : x, z]), soil: true },
    { outline: behindKerb(DIVIDER), soil: false },
    { outline: medianLine(south, south + RAMP_M, KERB_M), soil: true },
    { outline: medianLine(south + RAMP_M, GAP[0] - KERB_M, KERB_M), soil: false },
    { outline: medianLine(GAP[1] + KERB_M, -129, KERB_M), soil: false },
    { outline: medianLine(-129, north - RAMP_M, KERB_M), soil: true },
    { outline: medianLine(north - RAMP_M, north - KERB_M, KERB_M), soil: true },
  ];
}

/** Concrete pieces in a row beside the bus lane. */
function barriers(s: Solid, side: Side): void {
  for (const [from, to] of without(BARRIER.x, [GAP])) {
    for (let x = from; x + BARRIER.piece <= to; x += BARRIER.piece) {
      const end = x + BARRIER.piece;
      const z = (at: number): number => busLaneAt(side, at) + side * BARRIER.out;
      barrier(s, [x, roadY(x), z(x)], [end, roadY(end), z(end)], Math.round(x * 5) + side);
    }
  }
}

/** Low troughs with plants between the lanes and the cycle lane. Where the leaves of each are. */
function planters(s: Solid, side: Side): Matrix4[] {
  const stop = STOPS[side < 0 ? 0 : 1].x;
  const out: Matrix4[] = [];
  for (const [from, to] of without(PLANTERS.x, [[GAP[0] - 4, GAP[1] + 4], [stop - STOP_M, stop + STOP_M], ...gatesOf(side).map(([a, b]) => [a - 1, b + 1] as const)])) {
    for (let x = from; x + PLANTERS.piece <= to; x += PLANTERS.piece) {
      const [at, n] = [[x + PLANTERS.piece / 2 - 0.3, roadY(x), kerbAt(side, x) - side * PLANTERS.in] as const, Math.round(x) + side];
      planter(s, at, PLANTERS.piece - 0.6, n);
      out.push(plantIn(at, n));
    }
  }
  return out;
}

/** Clipped hedges behind the pavements: before the hotel and the mall in the west, before the two buildings in the east, before lawns (from … to is an `assumption`). */
export const HEDGES: readonly { side: Side; x: readonly [number, number] }[] = [
  { side: -1, x: [-292, -228] },
  { side: -1, x: [-186.4, -132] },
  { side: -1, x: [-103.4, -72] },
  { side: -1, x: [56, 99] },
  { side: 1, x: [-289, -258] },
  { side: 1, x: [-246, -163] },
];

/** The stone hut without windows in the hedge, north of Entrance C. */
const HUT = { x: [-106, -99], z: [-1.75, 0.95], high: 4 } as const;

/** The upright side of a pavement away from the road, up to its height. */
function edge(s: Solid, from: number, to: number, looksTo: Side, z: (x: number) => number, foot: (x: number) => number): void {
  for (const [a, b] of pieces(from, to)) {
    const [c, d] = looksTo > 0 ? [a, b] : [b, a];
    const at = (x: number, y: number): P3 => [x, y, z(x)];
    s.quad(at(c, foot(c)), at(d, foot(d)), at(d, pavementY(d)), at(c, pavementY(c)), STONE);
  }
}

/**
 * What stands up from the decks: kerbs, barriers, planters, hedges, the hut. `light`: on a phone kerb stones are three metres long, or they alone were a tenth of all its triangles. `next` as in `createStreetObjects`.
 * Where the leaves of the clipped plants are: strips on the hedges, and the tops in the planters.
 */
export async function thamrinSolids(s: Solid, light: boolean, next: () => Promise<void>): Promise<{ hedges: Matrix4[]; planters: Matrix4[] }> {
  const piece = light ? 3 : 1;
  const leaves = { hedges: [] as Matrix4[], planters: [] as Matrix4[] };
  const [south, north] = ROAD.x;
  for (const side of SIDES) {
    const row = (from: number, to: number, drop: number): void => {
      const line = [...pieces(from, to).map(([x]) => x), to].map((x): [number, number] => [x, kerbAt(side, x)]);
      kerb(s, side < 0 ? line : line.reverse(), -0.05, pavementY, { colors: [STONE], deep: EDGE_M, closed: false, piece, drop });
    };
    for (const x of without(ROAD.x, gatesOf(side))) row(...x, 0);
    // Down to a lip of 2 cm over the road.
    for (const x of gatesOf(side)) row(...x, PAVEMENT_Y - ROAD.y - 0.02);
    // Without it one looks under the pavement from far off, to the ground that goes without light.
    const outer = side < 0 ? WALKS[0] : WALKS[1];
    const stairs = OPENINGS.filter(({ z }) => z[0] < outer && z[1] > outer).map(({ x }) => x);
    for (const [from, to] of without(ROAD.x, stairs)) edge(s, from, to, side, () => outer, () => 0);
    await next();
    barriers(s, side);
    await next();
    leaves.planters.push(...planters(s, side));
    await next();
  }
  kerb(s, [...ISLAND, ...medianLine(south, GAP[0])], -0.05, medianY, { piece });
  kerb(s, DIVIDER, -0.05, medianY, { piece });
  await next();
  kerb(s, medianLine(GAP[1], north), -0.05, medianY, { piece });
  await next();
  for (const [a, b] of [[-127, HUT.x[0] - 0.3], [HUT.x[1] + 0.3, north - RAMP_M]] as const) leaves.hedges.push(...hedge(s, a, b, (x) => medianAt(-1, x) + 0.35, (x) => medianAt(1, x) - 0.35, MEDIAN_Y, 1));
  for (const { side, x: [a, b] } of HEDGES) {
    const [near, far] = [side < 0 ? WALKS[0] : WALKS[1], (side < 0 ? WALKS[0] : WALKS[1]) + side * 1.1];
    leaves.hedges.push(...hedge(s, a, b, () => Math.min(near, far), () => Math.max(near, far), 0, 1.5));
  }
  const { x, z, high } = HUT;
  s.box([x[0], MEDIAN_Y, z[0]], [x[1], MEDIAN_Y + high - 0.25, z[1]], '#8B8983')
    .box([x[0] - 0.15, MEDIAN_Y + high - 0.25, z[0] - 0.15], [x[1] + 0.15, MEDIAN_Y + high, z[1] + 0.15], '#A3A19A')
    .box([x[0] + 2.6, MEDIAN_Y, z[1]], [x[0] + 4.4, MEDIAN_Y + 2.3, z[1] + 0.03], '#5E6469');
  return leaves;
}

/** From one plant of the island to the next, and how much larger than a flower of the pond they are. */
const PLANT_M = 1.4;
const PLANT_SIZE = 1.35;

/** Low plants on the island south of the bus station: where each stands, its colour and its size. */
export function islandPlants(): { at: P3; color: string; size: number }[] {
  const colors = ['#7E8F73', '#6B2F38', '#8B9A45'] as const;
  const out: { at: P3; color: string; size: number }[] = [];
  const line = [...ISLAND, [ROAD.x[0], medianAt(1, ROAD.x[0])], [ROAD.x[0], medianAt(-1, ROAD.x[0])]] as const;
  for (let x = -323; x < ROAD.x[0]; x += PLANT_M) {
    // The two edges of the island at this x; it has no more, its corners go round.
    const edges = line.flatMap(([ax, az], i) => {
      const [bx, bz] = line[(i + 1) % line.length]!;
      return ax > x !== bx > x ? [az + ((bz - az) * (x - ax)) / (bx - ax)] : [];
    });
    const [west, east] = [Math.min(...edges) + 0.7, Math.max(...edges) - 0.7];
    for (let z = west; z <= east; z += PLANT_M) out.push({ at: [x, medianY(x), z], color: colors[x < -316 ? 0 : z < -0.4 ? 1 : 2]!, size: PLANT_SIZE });
  }
  return out;
}
