import { MathUtils } from 'three';
import type { StationFacilityId as FacilityId } from '../assets/facilityIds';
import type { Spot } from '../obstacles/obstacles';
import { escalatorHeight } from '../obstacles/stationObstacles';
import { GROUND_Y } from '../scene/Ground';
import { FACILITY_LAYOUT, facilityRise, STREET_Y } from '../scene/layout';
import type { P3 } from '../world/solid';
import { SHORT_STEPS, WALK } from '../world/gait';
import { groundAt, PAVEMENT_Y } from '../world/thamrin';

/** Metres a second over the ground: on the level, and on a landing between two flights. Like all that follows an `assumption`, by eye. */
export const PACE = 1.25;
const LANDING = 0.95;
/** How long the steps on a landing are: between two of 0.6 m, and three of 0.4 m in a long dress. */
const LANDS = 0.93;
/** The steps of an escalator (`STEP_SPEED_MPS`), and metres from one to the next. */
const [RIDE, PITCH] = [0.5, 0.4];
/** One gets faster or slower by so many metres a second in a second, and is pushed no harder than this to the side in a bend. */
const [RAMP, SIDEWAYS] = [1.2, 1.6];
/** So far a corner may be cut. */
const CUT_M = 0.14;
const SAMPLE_M = 0.05;
/** For a half turn on the spot, and how large the steps are meanwhile. */
const [TURN_S, SHUFFLE] = [1.1, 0.35];

/** Seconds from one row to the next. All walks have them at the same moments, so two of them can be held against each other. */
export const ROW_S = 0.2;
/**
 * Numbers of a row: x, y, z; which way one looks (x and z of one metre); the phase of the steps, and the same in a long dress (`SHORT_STEPS`);
 * how much of a whole step they are, 0 for somebody who stands; on a stair up to 1, down it to −1. On an escalator one stands, and yet the phase goes on as if one climbed it: for when it stops.
 */
export const ROW = 9;
const STRIDES = [WALK.stride, SHORT_STEPS.stride] as const;
export interface Walk {
  rows: Float32Array;
  /** Seconds from the first row to the last one. */
  takes: number;
}

/** Of a stair, in metres: how long a tread is, how many follow each other, from there to the next ones with the landing between them; and how fast one goes up and down over the ground. */
interface Treads {
  tread: number;
  many: number;
  period: number;
  up: number;
  down: number;
}
/** As `stairHeight` has it. */
const STAIR: Treads = { tread: 0.3, many: 12, period: 4.5, up: 0.5, down: 0.62 };
/** Two steps before an entrance, and the floor behind them (`steps` in entranceHouses.ts). */
const DOORSTEP: Treads = { tread: 0.35, many: 3, period: 3 * 0.35, up: 0.8, down: 0.85 };

/** A stair, or an escalator, which has no `treads`: its foot, the way it rises, how long and how high it is. */
export interface Flight {
  foot: P3;
  way: Spot;
  long: number;
  rise: number;
  treads?: Treads;
}
export function flightOf(id: FacilityId): Flight {
  const { kind, position: [x, y, z], length: long, rotationDeg } = FACILITY_LAYOUT[id];
  const [ux, uz] = [Math.cos((rotationDeg * Math.PI) / 180), -Math.sin((rotationDeg * Math.PI) / 180)];
  return { foot: [x - (ux * long) / 2, y, z - (uz * long) / 2], way: [ux, uz], long, rise: facilityRise(id), ...(kind === 'escalator' ? {} : { treads: STAIR }) };
}
/** The pavements; at their ends they go down to the streets there. */
export const PAVEMENT = GROUND_Y + PAVEMENT_Y;
/** Before an entrance: the edge of its floor, and the way in. */
export function doorstep([x, z]: Spot, [ux, uz]: Spot): Flight {
  const { tread, many, period } = DOORSTEP;
  return { foot: [x - ux * tread * (many - 1), PAVEMENT, z - uz * tread * (many - 1)], way: [ux, uz], long: period, rise: STREET_Y - PAVEMENT, treads: DOORSTEP };
}

/** `left`: metres to the left of the middle. A way that begins or ends on it has only what lies over the height `cut`, or under the height `under`. */
interface OnFlight {
  flight: Flight;
  up: boolean;
  left: number;
  cut?: number;
  under?: number;
}
/** A piece of a way: a place on the floor to go to, a flight, so many seconds to stand, or another pace from here on. */
export type Leg = Spot | OnFlight | { stay: number } | { pace: number };

/** While a foot that stands is right under the body its phase is this, on a stair as on the level (`WALK`: ahead / stride). */
const UNDER = WALK.ahead / WALK.stride;
const share = (at: number, from: number, to: number): number => Math.min(1, Math.max(0, (at - from) / (to - from)));

/** Where one treads on a stair, in metres from its foot: the middle of each tread, and twice on a landing. */
const treadsOf = ({ tread, many, period }: Treads, long: number): number[] =>
  Array.from({ length: Math.ceil(long / period) }, (_, f) => [...Array.from({ length: many }, (_, n) => f * period + tread * (n + 0.5)), f * period + (period + many * tread) / 2]).flat().filter((at) => at < long);

/** The way of the body up a stair: a line through the middles of the treads, level on a landing; and how much of a stair it is just there. */
function stairAt(from: number, { tread, many, period }: Treads, long: number, rise: number): { y: number; steep: number } {
  const flight = Math.max(0, Math.floor((from + tread / 2) / period));
  const on = from - flight * period;
  const [low, high] = [-tread / 2, many * tread - tread / 2];
  return { y: Math.min(rise, (rise / Math.ceil(long / period)) * (flight + share(on, low, high))), steep: Math.min(share(on, -tread, 0), share(on, many * tread, high - tread / 2)) };
}

/** By their rise: from the middle of an escalator to the place where the front edge of its steps comes in under the floor (`path` in its file). Whoever stands on a step has the heels so far behind that edge. */
const STEPS_FROM: Record<number, number> = { 8: -8.545, 10: -10.277 };
const HEELS = 0.12;
/** So far from its two ends one steps on an escalator and off it. */
const [ON, OFF] = [0.75, 0.7];

/** What there is to know of a way every few centimetres. */
interface Sample {
  x: number;
  y: number;
  z: number;
  dx: number;
  dz: number;
  /** Metres from the one before; and seconds that one stands in the same place since then. */
  far: number;
  wait: number;
  /** No faster than this. */
  most: number;
  steep: number;
  /** On a stair and on an escalator: the phase that the steps have here, for each of `STRIDES`. */
  beat?: readonly [number, number];
  /** On an escalator: metres that the front edge of the step under one has gone. */
  edge?: number;
}
function put(out: Sample[], at: Omit<Sample, 'far' | 'wait' | 'steep'> & { steep?: number }): void {
  const last = out.at(-1);
  const far = last ? Math.hypot(at.x - last.x, at.z - last.z, at.edge === undefined ? 0 : at.y - last.y) : 0;
  if (!last || far > 1e-6) out.push({ steep: 0, ...at, far, wait: 0 });
}

/** Whether the straight way from one place to another is free. */
type Free = (from: Spot, to: Spot) => boolean;

/** Over the floor from place to place, round at the corners, as far as they may be cut there. */
function level(out: Sample[], places: readonly Spot[], floor: number, pace: number, free: Free): void {
  const at = (x: number, z: number): Pick<Sample, 'x' | 'y' | 'z'> => ({ x, y: floor === PAVEMENT ? GROUND_Y + groundAt(x, z) : floor, z });
  const line = ([ax, az]: Spot, [bx, bz]: Spot): void => {
    const far = Math.hypot(bx - ax, bz - az);
    if (far < 1e-6) return;
    const n = Math.ceil(far / SAMPLE_M);
    for (let i = 0; i <= n; i++) put(out, { ...at(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n), dx: (bx - ax) / far, dz: (bz - az) / far, most: pace });
  };
  let from = places[0]!;
  for (let i = 1; i < places.length - 1; i++) {
    const [[ax, az], [x, z], [bx, bz]] = [places[i - 1]!, places[i]!, places[i + 1]!];
    const [long, next] = [Math.hypot(x - ax, z - az), Math.hypot(bx - x, bz - z)];
    if (long < 1e-6 || next < 1e-6) continue;
    const [ix, iz, ox, oz] = [(x - ax) / long, (z - az) / long, (bx - x) / next, (bz - z) / next];
    const turn = Math.acos(Math.min(1, Math.max(-1, ix * ox + iz * oz)));
    if (turn < 0.02) continue;
    for (let cut = CUT_M; ; cut /= 2) {
      const leg = Math.min(1, long / 2, next / 2, (2 * cut) / Math.sin(turn / 2));
      const n = Math.max(2, Math.ceil((2 * leg) / SAMPLE_M));
      // A curve from `leg` before the corner to `leg` behind it.
      const curve = Array.from({ length: n + 1 }, (_, k) => {
        const [back, on] = [leg * (1 - k / n), (leg * k) / n];
        const [dx, dz] = [ix * back + ox * on, iz * back + oz * on];
        const far = Math.hypot(dx, dz);
        return { x: x - (ix * back * back - ox * on * on) / leg, z: z - (iz * back * back - oz * on * on) / leg, dx: dx / far, dz: dz / far };
      });
      if (cut > 0.01 && !curve.every((p, k) => !k || free([curve[k - 1]!.x, curve[k - 1]!.z], [p.x, p.z]))) continue;
      line(from, [curve[0]!.x, curve[0]!.z]);
      const radius = (leg * Math.cos(turn / 2)) / Math.tan(turn / 2);
      const most = Math.min(pace, Math.max(0.35, Math.sqrt(SIDEWAYS * radius)));
      for (const p of curve) put(out, { ...p, ...at(p.x, p.z), most });
      from = [curve[n]!.x, curve[n]!.z];
      break;
    }
  }
  line(from, places.at(-1)!);
}

/** So many metres from its foot on a flight, or before and behind it. */
const onFlight = ({ flight: { foot: [x, , z], way: [ux, uz] }, up, left }: OnFlight, from: number): Spot => {
  const side = up ? left : -left;
  return [x + ux * from + uz * side, z + uz * from - ux * side];
};
/** The way begins and ends so far outside of a flight, and goes straight for so long before and behind it. */
const EDGE = 0.3;
export const STRAIGHT = 0.9;

/** What is left of a rest until a whole number of `every`. */
const upTo = (rest: number, every: number): number => ((rest % every) + every) % every;

/** `start`: whoever begins on an escalator is in step with it then. */
function climb(out: Sample[], on: OnFlight, start: number): void {
  const { flight: { foot: [, floor], way: [ux, uz], long, rise, treads: stair }, up, cut = -Infinity, under = Infinity } = on;
  const way = up ? 1 : -1;
  const middles = stair ? treadsOf(stair, long) : [];
  const treads = up ? middles : middles.map((at) => long - at).reverse();
  // On each tread one step; and over a landing two, in a long dress three.
  const short = treads.reduce<number[]>((sum, at, k) => [...sum, k ? sum[k - 1]! + (at - treads[k - 1]! > 1.5 * stair!.tread ? 1.5 : 1) : 0], []);
  const n = Math.ceil((long + 2 * EDGE) / SAMPLE_M);
  let [edge, before, need] = [0, floor, 0];
  // Standing still, each of its steps is where another one was: whole pitches from where they come out.
  const ride = (gone: number, y: number): Partial<Sample> => ({ edge: gone, beat: [gone / (2 * PITCH) + UNDER, gone / (2 * PITCH) + UNDER], steep: Math.min(share(y, floor, floor + 0.3), share(y, floor + rise, floor + rise - 0.3)) });
  for (let i = 0; i <= n; i++) {
    const gone = -EDGE + ((long + 2 * EDGE) * i) / n;
    const from = up ? gone : long - gone;
    const [x, z] = onFlight(on, from);
    const at = { x, z, dx: ux * way, dz: uz * way };
    if (!stair) {
      const front = from - long / 2 - HEELS;
      const y = floor + escalatorHeight(rise, Math.min(long / 2, Math.max(-long / 2, front)));
      const first = front < STEPS_FROM[rise]!;
      const step = Math.hypot((long + 2 * EDGE) / n, y - before);
      edge = first ? 0 : edge ? edge + step : front - STEPS_FROM[rise]!;
      before = y;
      if (y < cut || y > under) continue;
      if (!out.length && y > floor) {
        need ||= edge + upTo(RIDE * start - edge, PITCH);
        if (edge < need) continue;
        // The way begins between this place and the one before.
        const back = (edge - need) / step;
        const [bx, bz] = onFlight(on, from - (back * (long + 2 * EDGE)) / n);
        const lower = floor + escalatorHeight(rise, Math.min(long / 2, front - (back * (long + 2 * EDGE)) / n));
        put(out, { ...at, x: bx, z: bz, y: lower, most: RIDE, ...ride(need, lower) });
        if (edge === need) continue;
      }
      const steps = gone >= ON && gone <= long - OFF;
      put(out, { ...at, y, most: steps ? RIDE : PACE, ...(steps ? ride(edge, y) : {}) });
      continue;
    }
    const { y, steep } = stairAt(from, stair, long, rise);
    if (floor + y < cut || floor + y > under) continue;
    const k = treads.findIndex((tread) => tread >= gone);
    const [a, b] = [treads[k - 1], treads[k]];
    const between = a !== undefined && b !== undefined;
    const part = between ? (gone - a) / (b - a) : 0;
    put(out, {
      ...at,
      y: floor + y,
      most: (between ? LANDING : PACE) + steep * ((up ? stair.up : stair.down) - (between ? LANDING : PACE)),
      steep: steep * way,
      ...(between ? { beat: [(k - 1 + part) / 2 + UNDER, MathUtils.lerp(short[k - 1]!, short[k]!, part) / 2 + UNDER] } : {}),
    });
  }
}

export interface Way {
  /** The floor it begins on (`PAVEMENT` in the street), unless it begins on a flight. */
  y: number;
  legs: readonly Leg[];
  /** The second of the common clock at which it begins: by that clock the escalators go. */
  start?: number;
  /** One stands there before, or after, and looks that way (angle about +Y, 0 is +Z). Without it one comes in, or goes out, walking. */
  from?: number;
  to?: number;
  /** Whether a corner may be cut. */
  free?: Free;
}

/** A way on foot in rows, one every `ROW_S`: slower round corners and on stairs, each foot on its own tread, and on an escalator standing on one of its steps. */
export function walkOf({ y, legs, start = 0, from, to, free = () => true }: Way): Walk {
  const out: Sample[] = [];
  let [floor, pace] = [y, PACE];
  let places: Spot[] = [];
  const go = (): void => {
    // One place twice would be no corner.
    const apart = places.filter(([x, z], i) => !i || Math.hypot(x - places[i - 1]![0], z - places[i - 1]![1]) > 1e-6);
    if (apart.length > 1) level(out, apart, floor, pace, free);
    places = places.slice(-1);
  };
  legs.forEach((leg, i) => {
    if ('flight' in leg) {
      const { flight: { foot, long, rise }, up } = leg;
      const [before, first, last, behind] = [-STRAIGHT, -EDGE, long + EDGE, long + STRAIGHT].map((gone) => onFlight(leg, up ? gone : long - gone)) as [Spot, Spot, Spot, Spot];
      if (places.length) {
        places.push(before, first);
        go();
      }
      climb(out, leg, start);
      floor = foot[1] + (up ? rise : 0);
      places = i < legs.length - 1 ? [last, behind] : [];
    } else if ('stay' in leg) {
      go();
      out.push({ ...out.at(-1)!, far: 0, wait: leg.stay });
    } else if ('pace' in leg) {
      go();
      pace = leg.pace;
    } else places.push(leg);
  });
  go();
  const after = timed(out, start, from !== undefined, to !== undefined);
  return rowsOf(out, after, STRIDES.map((stride, i) => phased(out, after, stride, i as 0 | 1)), from, to);
}

/** Over so many metres one gets into step with an escalator or a stair. */
const [CATCH_M, FIT_M] = [4, 6];

/** Seconds after which one is at each sample: as fast as one may, and as one gets there and stops again. */
function timed(way: readonly Sample[], start: number, stood: boolean, stands: boolean): Float64Array {
  const n = way.length;
  const speed = Float64Array.from(way, ({ most, wait }, i) => (wait || way[i + 1]?.wait || (stood && !i) || (stands && i === n - 1) ? 0 : most));
  for (let i = 1; i < n; i++) speed[i] = Math.min(speed[i]!, Math.sqrt(speed[i - 1]! ** 2 + 2 * RAMP * way[i]!.far));
  for (let i = n - 2; i >= 0; i--) speed[i] = Math.min(speed[i]!, Math.sqrt(speed[i + 1]! ** 2 + 2 * RAMP * way[i + 1]!.far));
  const after = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    const { far, wait, edge } = way[i]!;
    const rides = way[i - 1]!.edge !== undefined;
    after[i] = after[i - 1]! + wait + (far ? far / (rides && edge !== undefined ? RIDE : Math.max(0.02, (speed[i]! + speed[i - 1]!) / 2)) : 0);
    if (rides || edge === undefined) continue;
    // Its front edge is where it is at whole times of the clock: one comes a little later, slower over the last metres.
    const late = upTo(edge / RIDE - start - after[i]!, PITCH / RIDE);
    let [metres, k] = [0, i];
    while (k > 0 && metres < CATCH_M && (k === i || (way[k]!.beat === undefined && way[k]!.edge === undefined))) metres += way[k--]!.far;
    for (let m = i, left = metres; m > k; left -= way[m--]!.far) after[m]! += metres ? (late * left) / metres : late;
  }
  return after;
}

const strideShare = (speed: number): number => Math.min(1.05, Math.max(0.3, Math.sqrt(speed / PACE)));

/** The phase of the steps at each sample: on the level by the way one goes, on a stair by its treads; before one the steps get a little longer or shorter, so that a foot comes on the first tread. */
function phased(way: readonly Sample[], after: Float64Array, stride: number, which: 0 | 1): Float64Array {
  const phase = new Float64Array(way.length);
  let off = NaN;
  for (let i = 1; i < way.length; i++) {
    const { far } = way[i]!;
    const beat = way[i]!.beat?.[which];
    const seconds = after[i]! - after[i - 1]!;
    phase[i] = phase[i - 1]! + (far && far / (stride * strideShare(far / seconds)));
    if (beat === undefined) off = NaN;
    else if (!Number.isNaN(off)) phase[i] = beat + off;
    else {
      const fit = upTo(beat - phase[i]! + 0.25, 0.5) - 0.25;
      let [metres, k] = [0, i];
      while (k > 0 && metres < FIT_M && (k === i || (way[k]!.beat === undefined && way[k]!.edge === undefined))) metres += way[k--]!.far;
      for (let m = i, left = metres; m > k; left -= way[m--]!.far) phase[m]! += metres ? (fit * left) / metres : fit;
      off = phase[i]! - beat;
    }
  }
  return phase;
}

/** From one angle to another, the short way round. */
const turnTo = (from: number, to: number): number => upTo(to - from + Math.PI, 2 * Math.PI) - Math.PI;
const soft = (s: number): number => s * s * (3 - 2 * s);

function rowsOf(way: readonly Sample[], after: Float64Array, phases: readonly Float64Array[], from?: number, to?: number): Walk {
  const [first, last] = [way[0]!, way.at(-1)!];
  const [out, in_] = [first, last].map(({ dx, dz }) => Math.atan2(dx, dz)) as [number, number];
  const turns = [from === undefined ? 0 : turnTo(from, out), to === undefined ? 0 : turnTo(in_, to)] as const;
  const [before, behind] = turns.map((turn) => (TURN_S * Math.abs(turn)) / Math.PI) as [number, number];
  const walks = after.at(-1)!;
  const takes = before + walks + behind;
  const many = Math.ceil(takes / ROW_S - 1e-6) + 1;
  const rows = new Float32Array(many * ROW);
  let i = 1;
  for (let n = 0; n < many; n++) {
    const t = Math.min(takes, n * ROW_S) - before;
    if ((t < 0 && before) || (t > walks && behind)) {
      const [at, k, done, yaw, turn] = t < 0 ? [first, 0, 1 + t / before, from!, turns[0]] : [last, way.length - 1, (t - walks) / behind, in_, turns[1]];
      const now = yaw + turn * soft(done);
      rows.set([at.x, at.y, at.z, Math.sin(now), Math.cos(now), ...phases.map((phase) => phase[k]! + (t < 0 ? t : t - walks)), SHUFFLE * Math.sin(Math.PI * done), 0], n * ROW);
      continue;
    }
    while (i < way.length - 1 && after[i]! < t) i++;
    const [a, b] = [way[i - 1]!, way[i]!];
    const long = after[i]! - after[i - 1]!;
    const s = long ? share(t, after[i - 1]!, after[i]!) : 1;
    const mix = (u: number, v: number): number => u + (v - u) * s;
    const [dx, dz] = [mix(a.dx, b.dx), mix(a.dz, b.dz)];
    const far = Math.hypot(dx, dz) || 1;
    const goes = b.far > 0 && b.edge === undefined;
    rows.set([mix(a.x, b.x), mix(a.y, b.y), mix(a.z, b.z), dx / far, dz / far, ...phases.map((phase) => mix(phase[i - 1]!, phase[i]!)), goes ? (b.steep || a.steep ? 1 : b.beat ? LANDS : strideShare(b.far / long)) : 0, mix(a.steep, b.steep)], n * ROW);
  }
  return { rows, takes };
}

/** Where one is so many seconds after the first row, as a row. */
export function rowAt({ rows }: Walk, seconds: number, out: Float32Array): Float32Array {
  const last = rows.length / ROW - 1;
  const at = Math.min(last, Math.max(0, seconds / ROW_S));
  const n = Math.min(last - 1, Math.floor(at));
  const s = at - n;
  for (let k = 0; k < ROW; k++) out[k] = rows[n * ROW + k]! * (1 - s) + rows[(n + 1) * ROW + k]! * s;
  // Between two directions one is too short: in a turn he would get as thin as that.
  const far = Math.hypot(out[3]!, out[4]!) || 1;
  for (const k of [3, 4]) out[k]! /= far;
  return out;
}
