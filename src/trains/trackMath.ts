import { BOX_CENTRE_X, BOX_LENGTH, type Track } from '../scene/layout';

/** Simulator `stop_position_m` (internal/config/assumptions.json, `assumption`): consist centre at x = 0. */
export const STOP_POSITION_M = 150;
/** Box end walls at x = BOX_CENTRE_X ± BOX_LENGTH / 2 (−256.8 and 143.2): train materials clip there. */
export const CLIP_X: readonly [min: number, max: number] = [BOX_CENTRE_X - BOX_LENGTH / 2, BOX_CENTRE_X + BOX_LENGTH / 2];
/** Half a consist (60 m): a consist whose centre is further out than this past an end wall is outside the box. */
const CONSIST_HALF_M = 60;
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

export function isConsistVisible(x: number): boolean {
  return insideBox(x, CONSIST_HALF_M);
}

export function asTrack(track: number): Track | null {
  return track === 1 || track === 2 ? track : null;
}
