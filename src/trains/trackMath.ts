import { BOX_CENTRE_X, BOX_LENGTH, type Track } from '../scene/layout';

/** Simulator `stop_position_m` (internal/config/assumptions.json, `assumption`): consist centre at x = 0. */
export const STOP_POSITION_M = 150;
/** Box end walls at x = BOX_CENTRE_X ± BOX_LENGTH / 2 (−256.8 and 143.2): train materials clip there. */
export const CLIP_X: readonly [min: number, max: number] = [BOX_CENTRE_X - BOX_LENGTH / 2, BOX_CENTRE_X + BOX_LENGTH / 2];
/** Half a consist (60 m): a consist whose centre is further out than this past an end wall is outside the box. */
export const CONSIST_HALF_M = 60;
/** Car origins in the consist frame, leading head car first (assets README "Stopping datum"). */
export const CAR_OFFSETS = [50, 30, 10, -10, -30, -50] as const;

/** True between the box end walls, widened by `margin` metres at each end. */
export function insideBox(x: number, margin = 0): boolean {
  return x >= CLIP_X[0] - margin && x <= CLIP_X[1] + margin;
}

/** Increasing position_m runs toward Lebak Bulus = south = −X (constraints "Track geometry"). */
export function trainCentreX(positionM: number): number {
  return STOP_POSITION_M - positionM;
}

/** A train brakes and pulls away with this (m/s², `assumption`). */
const PULL = 0.8;
/** The simulator publishes the last 300 m to the stop (`arriving_start_m`) in 40 s (`arriving_s`), and the first 300 m from it (`departed_m`) in 30 s (`departed_after_s`), each at one speed. */
const RUN_M = 300;
const COMES_S = 40;
const LEAVES_S = 30;

/** Where one sees a train that is published at `x`: it brakes before its stop and pulls away from it, and is where the simulator has it at both ends of those 300 m. */
export function drawnX(x: number, leaving: boolean): number {
  if (x >= 0 || x <= -RUN_M) return x;
  const all = leaving ? LEAVES_S : COMES_S;
  const seconds = (-x / RUN_M) * all;
  /** Its speed on the open part, so that all of it takes as long as published. */
  const speed = PULL * all - Math.sqrt((PULL * all) ** 2 - 2 * PULL * RUN_M);
  return seconds < speed / PULL ? -(PULL / 2) * seconds ** 2 : speed ** 2 / (2 * PULL) - speed * seconds;
}

export function isConsistVisible(x: number): boolean {
  return insideBox(x, CONSIST_HALF_M);
}

export function asTrack(track: number): Track | null {
  return track === 1 || track === 2 ? track : null;
}
