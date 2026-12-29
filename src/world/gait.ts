import type { P3 } from './solid';

/** Heights of the joints of a figure over its soles, in metres; `_PART` of its files carries them in centimetres (`people.ts`). */
export interface Joints {
  hip: number;
  knee: number;
  shoulder: number;
  elbow: number;
}

/**
 * How a body is bent, in radians, left before right. Hips and shoulders: forwards is positive. Knees and elbows: how far they are bent.
 * `out`: legs and arms to their side. `up` and `side`: metres that the whole body is moved, `side` to its left.
 */
export interface Pose {
  hip: readonly [number, number];
  knee: readonly [number, number];
  shoulder: readonly [number, number];
  elbow: readonly [number, number];
  /** The upper body to the front. */
  lean: number;
  legOut?: readonly [number, number];
  armOut?: number;
  up: number;
  side?: number;
}

const TURN = 2 * Math.PI;
/** The hand of a figure hangs so far under its elbow. */
const FOREARM = 0.24;

/** Of a triangle with these sides, the angle between a and b. */
const corner = (a: number, b: number, c: number): number => Math.acos(Math.min(1, Math.max(-1, (a * a + b * b - c * c) / (2 * a * b))));

/** Bends a leg so that its sole comes `ahead` of the hip and `below` it. What is too far away is reached for with a straight leg. */
export function reach(thigh: number, shin: number, ahead: number, below: number): { hip: number; knee: number } {
  const far = Math.min(Math.hypot(ahead, below), (thigh + shin) * 0.9999);
  return { hip: Math.atan2(ahead, below) + corner(thigh, far, shin), knee: Math.PI - corner(thigh, shin, far) };
}

/** Between two places with these speeds there, `s` from 0 to 1. */
const between = (a: number, va: number, b: number, vb: number, s: number): number =>
  a * (1 + 2 * s) * (1 - s) ** 2 + va * s * (1 - s) ** 2 + b * s * s * (3 - 2 * s) + vb * s * s * (s - 1);

export interface Gait {
  /** Metres from one step of a foot to its next one. */
  stride: number;
  /** Share of the cycle in which a foot stands; over a half: walking, under it: running. */
  stands: number;
  /** So far before the hip it comes down. */
  ahead: number;
  lift: number;
  /** The lower, the earlier it is highest. */
  early: number;
  /** The hips are so far under their height at rest, and go up and down by that much. */
  low: number;
  bounce: number;
  lean: number;
  /** How far the arms swing, and how much their elbows are bent. */
  arms: number;
  elbow: number;
  /** On a stair: metres up for each one ahead, below 0 on the way down. */
  slope?: number;
}
export const WALK: Gait = { stride: 1.2, stands: 0.54, ahead: 0.325, lift: 0.1, early: 0.75, low: 0.014, bounce: 0.018, lean: 0.03, arms: 0.42, elbow: 0.3 };
/** In a long dress. */
export const SHORT_STEPS: Gait = { ...WALK, stride: 0.95, ahead: 0.26, lift: 0.07, arms: 0.28 };
/** On the stairs of the station: a foot on every other tread of 30 cm, each a sixth of a metre higher (`stairHeight`). */
export const CLIMB: Gait = { stride: 0.6, stands: 0.58, ahead: 0.1625, lift: 0.15, early: 0.7, low: 0.115, bounce: 0.012, lean: 0.12, arms: 0.22, elbow: 0.45, slope: 5 / 9 };
export const DESCEND: Gait = { ...CLIMB, lift: 0.12, early: 0.85, lean: 0, slope: -5 / 9 };
export const RUN: Gait = { stride: 2.05, stands: 0.34, ahead: 0.28, lift: 0.42, early: 0.72, low: 0.05, bounce: 0.045, lean: 0.14, arms: 0.75, elbow: 1.55 };

/** Where a foot is, `phase` 0 to 1 from one step to the next: while it stands it stays where it is on the road. */
export function footAt({ stride, stands, ahead, lift, early }: Gait, phase: number): { ahead: number; up: number } {
  const p = phase - Math.floor(phase);
  if (p < stands) return { ahead: ahead - p * stride, up: 0 };
  const s = (p - stands) / (1 - stands);
  const back = -stride * (1 - stands);
  return { ahead: between(ahead - stride * stands, back, ahead, back, s), up: lift * Math.sin(Math.PI * s ** early) ** 1.5 };
}

const both = <T,>(of: (off: number) => T): [T, T] => [of(0), of(0.5)];
const legs = (j: Joints, foot: (off: number) => { ahead: number; below: number }): Pick<Pose, 'hip' | 'knee'> => {
  const [l, r] = both((off) => reach(j.hip - j.knee, j.knee, foot(off).ahead, foot(off).below));
  return { hip: [l.hip, r.hip], knee: [l.knee, r.knee] };
};

export function stepping(j: Joints, g: Gait, phase: number): Pose {
  // Who walks is highest over the standing foot, who runs between two steps.
  const high = g.stands > 0.5 ? -Math.cos(2 * TURN * phase) : Math.sin(2 * TURN * (phase + 0.03));
  const up = g.bounce * (high - 1) - g.low;
  const swing = Math.cos(TURN * (phase - 0.02));
  return {
    ...legs(j, (off) => {
      const foot = footAt(g, phase + off);
      return { ahead: foot.ahead, below: j.hip + up - foot.up - (g.slope ?? 0) * foot.ahead };
    }),
    shoulder: [0.05 - g.arms * swing, 0.05 + g.arms * swing],
    elbow: [g.elbow * (1 - 0.35 * swing), g.elbow * (1 + 0.35 * swing)],
    lean: g.lean,
    up,
  };
}

/** Shoulders and elbows that bring both hands to a place before and over the hips, from an upper body that leans. */
function holding(j: Joints, lean: number, ahead: number, over: number): Pick<Pose, 'shoulder' | 'elbow' | 'lean'> {
  const high = j.shoulder - j.hip;
  // An elbow bends the other way than a knee, and the arms lean with the body.
  const { hip, knee } = reach(j.shoulder - j.elbow, FOREARM, high * Math.sin(lean) - ahead, high * Math.cos(lean) - over);
  return { shoulder: [lean - hip, lean - hip], elbow: [knee, knee], lean };
}

/** Of a bicycle, from the road under its cranks: metres to the front and up. Its cranks turn once in `gear` metres. */
export const BICYCLE = { seat: [-0.2, 0.87], crank: [0, 0.29], arm: 0.165, bars: [0.44, 1.02], gear: 4.6 } as const;
export function cycling(j: Joints, phase: number): Pose {
  const { seat, crank, arm, bars } = BICYCLE;
  return {
    ...legs(j, (off) => ({ ahead: crank[0] - seat[0] + arm * Math.sin(TURN * (phase + off)), below: seat[1] - crank[1] - arm * Math.cos(TURN * (phase + off)) })),
    ...holding(j, 0.55, bars[0] - seat[0], bars[1] - seat[1]),
    up: seat[1] - j.hip,
  };
}

/** Of a scooter, as its file has it, in metres from the road under its middle: the top of the seat, the middle of the right grip and of the right shoe. */
export interface Seat {
  seat: readonly [x: number, y: number];
  bars: P3;
  feet: P3;
}
/** Of a figure at rest, in metres: how far the middle of a hand hangs to its side, over its soles and ahead, and how far a shoe stands to its side. */
export interface Ends {
  hand: P3;
  shoe: number;
}
/** The joint of the hips is so far over the seat, and the middle of a shoe over its sole. */
const [SITS_M, SOLE_M] = [0.09, 0.04];
/** The joints of leg and arm lie so far beside the middle of the body: the ways that `BENT` spreads them about. */
const BESIDE = { leg: 0.08, arm: 0.155 } as const;
export function riding(j: Joints & Ends, { seat: [back, top], bars, feet }: Seat): Pose {
  const [hips, lean] = [top + SITS_M, 0.12];
  const below = hips - feet[1] + SOLE_M;
  // The grip as the upper body has it, from its shoulder: to its side, down and ahead.
  const [ahead, over] = [bars[0] - back, bars[1] - hips];
  const [out, down, far] = [bars[2] - BESIDE.arm, j.shoulder - j.hip - over * Math.cos(lean) - ahead * Math.sin(lean), ahead * Math.cos(lean) - over * Math.sin(lean)];
  // At rest the hand hangs `rests` to the side: the arm first reaches down and ahead, then it is spread until both are where they should be.
  const [rests, under, before] = [j.hand[0] - BESIDE.arm, j.elbow - j.hand[1], j.hand[2]];
  const drop = Math.sqrt(down ** 2 + out ** 2 - rests ** 2);
  const arm = reach(j.shoulder - j.elbow, Math.hypot(under, before), -far, drop);
  return {
    ...legs(j, () => ({ ahead: feet[0] - back, below })),
    shoulder: both(() => -arm.hip),
    elbow: both(() => arm.knee - Math.atan2(before, under)),
    lean,
    legOut: both(() => Math.asin((feet[2] - j.shoe) / below)),
    armOut: Math.atan2(out, down) - Math.atan2(rests, drop),
    up: hips - j.hip,
  };
}

/** Where a place in the head of somebody at rest comes to be when his upper body leans: metres ahead and up. `neck`: the height of the joint that keeps the head upright (`BENT`). */
export function headAt({ hip }: Joints, neck: number, high: number, lean: number): [ahead: number, up: number] {
  const [back, over] = [-(high - neck) * Math.sin(0.8 * lean), neck - hip + (high - neck) * Math.cos(0.8 * lean)];
  return [back * Math.cos(lean) + over * Math.sin(lean), hip + over * Math.cos(lean) - back * Math.sin(lean)];
}

/** From one push to the next with the same leg. */
export const GLIDE_M = 7;
/** Under the shoes: the wheels of a skate, and a board. */
export const SKATE = 0.08;
export const BOARD = 0.11;
export function skating(j: Joints, phase: number): Pose {
  // Each leg carries for half of the time; then it pushes to its side and to the back, and comes in again.
  const push = both((off) => Math.max(0, Math.sin(TURN * (phase + off))));
  const hips = j.hip - 0.07;
  const sway = Math.sin(TURN * phase);
  return {
    ...legs(j, (off) => {
      const out = Math.max(0, Math.sin(TURN * (phase + off)));
      return { ahead: 0.06 - 0.34 * out, below: hips - 0.05 * out };
    }),
    shoulder: [0.55 * sway - 0.1, -0.55 * sway - 0.1],
    elbow: [0.7, 0.7],
    lean: 0.42,
    legOut: [0.42 * push[0], 0.42 * push[1]],
    armOut: 0.18,
    up: SKATE - 0.07,
    side: -0.1 * sway,
  };
}

/** One foot on the board, which now and then the other one pushes. */
export function boarding(j: Joints, phase: number): Pose {
  const hips = j.hip - 0.06;
  const pushes = phase < 0.4 ? Math.sin((Math.PI * phase) / 0.4) : 0;
  return {
    ...legs(j, (off) => (off ? { ahead: phase < 0.4 ? 0.25 * Math.cos((Math.PI * phase) / 0.4) - 0.2 * pushes : -0.25 + 0.5 * between(0, 0, 1, 0, (phase - 0.4) / 0.6) - 0.02, below: hips + BOARD * pushes * 0.95 } : { ahead: 0.16, below: hips })),
    shoulder: [0.25 - 0.35 * pushes, 0.15 + 0.4 * pushes],
    elbow: [0.45, 0.45],
    lean: 0.12 + 0.16 * pushes,
    // Both feet on the middle of the board, but for the one that pushes beside it.
    legOut: [-0.11, 0.17 * pushes - 0.11],
    armOut: 0.35 - 0.15 * pushes,
    up: BOARD - 0.06,
  };
}

/** The camera is held before the eyes: metres from the middle of the body and over the shoulders. */
export const CAMERA = { ahead: 0.24, over: 0.2 } as const;
/** With the elbows out, which brings the hands together over the shoulders. */
const aiming = (j: Joints): Pick<Pose, 'shoulder' | 'elbow' | 'lean' | 'armOut'> => ({ ...holding(j, 0.04, CAMERA.ahead, j.shoulder - j.hip + CAMERA.over - 0.02), armOut: 0.8 });
export const photographing = (j: Joints): Pose => ({ hip: [0.06, -0.06], knee: [0, 0], ...aiming(j), legOut: [0.08, 0.08], up: 0 });
export function kneeling(j: Joints): Pose {
  const [thigh, shin] = [j.hip - j.knee, j.knee];
  const hips = thigh + 0.05;
  const front = reach(thigh, shin, 0.3, hips);
  return { hip: [front.hip, -0.05], knee: [front.knee, Math.PI / 2 - 0.05], ...aiming(j), up: hips - j.hip };
}
/** For a picture: one waves, one has the arms at the hips, one stands still. */
export const posing = (_: Joints, who: number): Pose =>
  ({ hip: [0, 0], knee: [0, 0], shoulder: who % 3 === 0 ? [2.7, 0] : [0, 0], elbow: who % 3 === 0 ? [0.5, 0.1] : [0.1, 0.1], lean: 0, legOut: [0.05, 0.05], armOut: who % 3 === 1 ? 0.35 : 0.06, up: 0 });

/** Of an `out` for the instances: four numbers for the legs, four for the arms, four for the body, then `up` and `side`. */
export const POSE_SIZE = 14;
export const poseRow = ({ hip, knee, shoulder, elbow, lean, legOut = [0, 0], armOut = 0, up, side = 0 }: Pose): number[] =>
  [hip[0], knee[0], hip[1], knee[1], shoulder[0], elbow[0], shoulder[1], elbow[1], lean, legOut[0], legOut[1], armOut, up, side];

const STEPS = 48;
/** A whole cycle, worked out once: a frame then only looks it up. */
export const cycle = (pose: (phase: number) => Pose): Float32Array => Float32Array.from(Array.from({ length: STEPS + 1 }, (_, i) => poseRow(pose((i % STEPS) / STEPS))).flat());
/** The row for a phase, any number: only what comes after the point counts. */
export function lookUp(table: Float32Array, phase: number, out: Float32Array): Float32Array {
  const at = (phase - Math.floor(phase)) * STEPS;
  const from = Math.min(STEPS - 1, Math.floor(at));
  for (let k = 0; k < POSE_SIZE; k++) out[k] = table[from * POSE_SIZE + k]! * (1 - at + from) + table[(from + 1) * POSE_SIZE + k]! * (at - from);
  return out;
}
