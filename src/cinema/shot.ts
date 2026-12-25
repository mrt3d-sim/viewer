import type { CameraPose } from '../camera/presets';

// The one place with the path: the film tool of the demo videos plays the shot in the page.

/** Seconds that the camera moves, and with the still picture at the end. */
export const MOVE_S = 24;
export const SHOT_S = MOVE_S + 2;

/** The middle of the pond on the ground (`POND`, `GROUND_Y`). */
export const MIDDLE = [-390.5, 17.2, 3] as const;

/**
 * Where the camera is round a middle, which goes along the road at the end: bearing in degrees from +x (north) towards +z (east), metres out and
 * up; x and z of that middle; x and z of what it looks at and how high that is, wide and upright; the angle of the picture from top to bottom,
 * wide and upright. `goes`: how much of each a second, so that the move has no kink.
 * The bare top of the column stays out of the picture: people miss the statue there, which is not modelled (decision 603). Going round, the
 * camera looks down at the water; then it rises past the column, not behind it.
 */
const KEYS = [
  { at: 0, is: [82, 60, 5, -390.5, 3, -390.5, 3, 6, 0, 27, 38], goes: [6.5, 0, 0, 0, 0, 0, 0, 0, 0, 0.2, 0.2] },
  { at: 8, is: [147, 54, 7, -390.5, 3, -390.5, 3, 5, -0.5, 29, 40], goes: [7.4, -0.4, 0.3, 0, 0, 0, 0, -0.4, -0.6, 0.3, 0.6] },
  { at: 13.5, is: [177, 50, 11.5, -380, 1, -362, 3, 2, -6, 31, 45], goes: [5.2, -0.6, 1.5, 5, -0.4, 9.5, 0, -0.8, -0.8, 0.3, 0.3] },
  { at: MOVE_S, is: [187, 72, 43, -303, -4, -222, -2, 5, 6, 35, 52], goes: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
] as const;

export interface CinemaPose extends CameraPose {
  /** Vertical angle of the picture between the bars, not of the whole canvas. */
  fov: number;
}

/** From `a` to `b` in `h` seconds, through both at the speed of each and with no pull at either, so that neither speed nor turn ever jumps. `s`: how much of that time has gone, 0 … 1. */
export function between(a: number, b: number, h: number, leaves: number, arrives: number, s: number): number {
  return a + (b - a) * s ** 3 * (10 - 15 * s + 6 * s * s) + h * leaves * (s - s ** 3 * (6 - 8 * s + 3 * s * s)) - h * arrives * s ** 3 * (4 - 7 * s + 3 * s * s);
}

/** The camera `seconds` after the beginning. Before it and after the move it stands still. */
export function cinemaPose(seconds: number, upright: boolean): CinemaPose {
  const t = Math.min(MOVE_S, Math.max(0, seconds));
  const next = Math.max(1, KEYS.findIndex((key) => key.at >= t));
  const [a, b] = [KEYS[next - 1]!, KEYS[next]!];
  const h = b.at - a.at;
  const [bearing, out, up, midX, midZ, lookX, lookZ, wideUp, tallUp, wide, tall] = a.is.map((from, i) => between(from, b.is[i]!, h, a.goes[i]!, b.goes[i]!, (t - a.at) / h)) as [number, number, number, number, number, number, number, number, number, number, number];
  const angle = (bearing * Math.PI) / 180;
  return {
    eye: [midX + out * Math.cos(angle), MIDDLE[1] + up, midZ + out * Math.sin(angle)],
    target: [lookX, MIDDLE[1] + (upright ? tallUp : wideUp), lookZ],
    fov: upright ? tall : wide,
  };
}
