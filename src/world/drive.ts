import { MathUtils, type CatmullRomCurve3 } from 'three';
import type { Spot } from './people';
import { groundAt } from './thamrin';

/** How somebody drives (`assumption`, by eye). Metres and seconds. */
export interface Manner {
  /** Where nothing holds them back. */
  speed: number;
  /** The most they brake, speed up and let a bend push them to its side, m/s². */
  brakes: number;
  gains: number;
  side: number;
  /** From the middle of the vehicle back to its rear axle, and from there to the front one. */
  rear: number;
  axles: number;
  /** For each m/s², in radians: how far the body leans out of a bend (below 0: into it), and dips when it brakes. */
  lean: number;
  dip: number;
  /** So many metres to the right of the line. */
  right?: number;
  /** An x at which one stands, and for how long. */
  stop?: readonly [x: number, seconds: number];
}

/** A vehicle at a second: its middle on the road, and the way it looks. */
export interface Moment extends Spot {
  /** Of the road under it: metres up for each one ahead. */
  slope: number;
  /** Metres that its wheels have rolled, and metres a second. */
  gone: number;
  speed: number;
  /** In radians, all to the right: how far the front wheels are turned and the body leans; and how far its nose dips. */
  steer: number;
  lean: number;
  dip: number;
  /** 1 while its brake lamps are on. */
  brakes: number;
}
const FIELDS = ['x', 'y', 'z', 'dx', 'dz', 'slope', 'gone', 'speed', 'steer', 'lean', 'dip', 'brakes'] as const satisfies readonly (keyof Moment)[];
export const moment = (): Moment => ({ x: 0, y: 0, z: 0, dx: 1, dz: 0, slope: 0, gone: 0, speed: 0, steer: 0, lean: 0, dip: 0, brakes: 0 });

const [STEP_M, STEP_S] = [0.25, 0.1];
/** A bend is taken as its mean over so many steps to both sides: that is how fast somebody turns the wheel. */
const TURNS_OVER = 8;
/** Somebody looks so many steps ahead and back for the sharpest place of a bend, and drives evenly through all of it. */
const EVEN_OVER = 48;
/** The body swings on its springs so often a second; how fast that dies away, 1: at once. */
const SWINGS = 1.1;
const DIES = { lean: 0.8, dip: 0.4 } as const;
/** Brake lamps come on from here, m/s². Less is only the foot off the pedal. */
const LAMPS = 0.7;

/** At each place what comes out of all values so many places before and behind it. */
const around = (list: readonly number[], many: number, of: (near: readonly number[]) => number): number[] => list.map((_, i) => of(list.slice(Math.max(0, i - many), i + many + 1)));
const mean = (near: readonly number[]): number => near.reduce((sum, v) => sum + v, 0) / near.length;

/**
 * Along a line from end to end, worked out once: a frame only looks up a second of it. Everybody on a line drives by the same table, one after the other, so nobody ever drives into another. The middle
 * of the vehicle goes along the line; its rear axle is pulled along behind and never slides to its side, and the front wheels are turned as that asks for.
 */
export class Drive {
  /** Seconds and metres from end to end. */
  readonly takes: number;
  readonly length: number;
  private readonly rows: Float32Array;

  constructor(curve: CatmullRomCurve3, { speed, brakes, gains, side, rear, axles, lean, dip, right = 0, stop }: Manner) {
    const count = Math.round(curve.getLength() / STEP_M);
    const line = curve.getSpacedPoints(count);
    const at = line.map(({ x, z }, i) => {
      const [a, b] = [line[Math.max(0, i - 1)]!, line[Math.min(count, i + 1)]!];
      const far = Math.hypot(b.x - a.x, b.z - a.z);
      return { x: x - (right * (b.z - a.z)) / far, z: z + (right * (b.x - a.x)) / far };
    });

    const [first, second] = [at[0]!, at[1]!];
    const begins = Math.hypot(second.x - first.x, second.z - first.z);
    let axle = { x: first.x - (rear * (second.x - first.x)) / begins, z: first.z - (rear * (second.z - first.z)) / begins };
    let way = { dx: (second.x - first.x) / begins, dz: (second.z - first.z) / begins };
    let gone = 0;
    const steps = at.map(({ x, z }) => {
      const far = Math.hypot(x - axle.x, z - axle.z);
      const now = { dx: (x - axle.x) / far, dz: (z - axle.z) / far };
      const next = { x: x - rear * now.dx, z: z - rear * now.dz };
      const rolled = Math.hypot(next.x - axle.x, next.z - axle.z);
      // It stands at the first step.
      const bend = rolled > STEP_M / 4 ? (way.dx * now.dz - way.dz * now.dx) / rolled : 0;
      gone += rolled;
      [axle, way] = [next, now];
      const [low, high] = [groundAt(next.x, next.z), groundAt(next.x + axles * now.dx, next.z + axles * now.dz)];
      return { x, z, ...now, gone, bend, slope: (high - low) / axles, y: low + ((high - low) * rear) / axles };
    });
    const bends = around(steps.map(({ bend }) => bend), TURNS_OVER, mean);

    const stands = stop ? at.findIndex(({ x }, i) => i > 0 && (x - stop[0]) * (at[i - 1]!.x - stop[0]) <= 0) : -1;
    const most = bends.map((bend) => Math.min(speed, Math.sqrt(side / Math.max(Math.abs(bend), 1e-6))));
    // The mean of the lowest ones near by is nowhere over the most.
    const speeds = around(around(most, EVEN_OVER, (near) => Math.min(...near)), EVEN_OVER, mean);
    if (stands >= 0) speeds[stands] = 0;
    for (let i = count - 1; i >= 0; i--) speeds[i] = Math.min(speeds[i]!, Math.sqrt(speeds[i + 1]! ** 2 + 2 * brakes * STEP_M));
    for (let i = 1; i <= count; i++) speeds[i] = Math.min(speeds[i]!, Math.sqrt(speeds[i - 1]! ** 2 + 2 * gains * STEP_M));
    /** When it leaves each step. */
    const leaves = new Float64Array(count + 1);
    for (let i = 0; i <= count; i++) leaves[i] = (i ? leaves[i - 1]! + (2 * STEP_M) / (speeds[i - 1]! + speeds[i]!) : 0) + (i === stands ? stop![1] : 0);
    this.takes = leaves[count]!;
    this.length = steps[count]!.gone;

    const rows = Math.ceil(this.takes / STEP_S) + 2;
    this.rows = new Float32Array(rows * FIELDS.length);
    const body = { lean: { at: 0, goes: 0 }, dip: { at: 0, goes: 0 } };
    const swing = (which: keyof typeof body, to: number): number => {
      const [part, often] = [body[which], 2 * Math.PI * SWINGS];
      for (let k = 0; k < 8; k++) {
        part.goes += ((to - part.at) * often ** 2 - 2 * DIES[which] * often * part.goes) * (STEP_S / 8);
        part.at += part.goes * (STEP_S / 8);
      }
      return part.at;
    };
    let i = 0;
    for (let n = 0; n < rows; n++) {
      const time = Math.min(n * STEP_S, this.takes);
      while (i < count - 1 && leaves[i + 1]! - (i + 1 === stands ? stop![1] : 0) <= time) i++;
      const [a, b, was, will] = [steps[i]!, steps[i + 1]!, speeds[i]!, speeds[i + 1]!];
      const since = Math.max(0, time - leaves[i]!);
      const still = i === stands && since === 0;
      const gains = still ? 0 : (will ** 2 - was ** 2) / (2 * STEP_M);
      const part = Math.min(1, (was * since + (gains * since ** 2) / 2) / STEP_M);
      const bend = MathUtils.lerp(bends[i]!, bends[i + 1]!, part);
      const goes = was + gains * since;
      const between = (key: 'x' | 'y' | 'z' | 'dx' | 'dz' | 'slope' | 'gone'): number => MathUtils.lerp(a[key], b[key], part);
      const row: Moment = {
        ...{ x: between('x'), y: between('y'), z: between('z'), dx: between('dx'), dz: between('dz'), slope: between('slope'), gone: between('gone') },
        speed: goes,
        steer: Math.atan(axles * bend),
        lean: swing('lean', -lean * goes ** 2 * bend),
        dip: swing('dip', -dip * gains),
        brakes: still || gains < -LAMPS ? 1 : 0,
      };
      this.rows.set(FIELDS.map((key) => row[key]), n * FIELDS.length);
    }
  }

  /** So many seconds after it came in, from 0 to `takes`. */
  at(seconds: number, out: Moment): Moment {
    const row = MathUtils.clamp(seconds, 0, this.takes) / STEP_S;
    const [from, part] = [Math.floor(row) * FIELDS.length, row - Math.floor(row)];
    for (let k = 0; k < FIELDS.length; k++) out[FIELDS[k]!] = this.rows[from + k]! * (1 - part) + this.rows[from + FIELDS.length + k]! * part;
    return out;
  }
}
