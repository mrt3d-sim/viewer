import type { Track } from '../scene/layout';

/** Simulator `stop_position_m` (internal/config/assumptions.json, `assumption`): consist centre at x = 0. */
export const STOP_POSITION_M = 150;
/** Box end walls at x = ±BOX_LENGTH / 2: train materials clip there. */
export const CLIP_X = 150;
/** Clip x plus half a consist overhang (60 m): beyond this the whole consist is outside the box. */
export const VISIBLE_HALF_RANGE = CLIP_X + 60;
/** Car origins in the consist frame, leading head car first (assets README "Stopping datum"). */
export const CAR_OFFSETS = [50, 30, 10, -10, -30, -50] as const;

/** Increasing position_m runs toward Lebak Bulus = south = −X (constraints "Track geometry"). */
export function trainCentreX(positionM: number): number {
  return STOP_POSITION_M - positionM;
}

export function isConsistVisible(x: number): boolean {
  return Math.abs(x) <= VISIBLE_HALF_RANGE;
}

export function asTrack(track: number): Track | null {
  return track === 1 || track === 2 ? track : null;
}
