import type { CameraPose } from '../camera/presets';

// No other import: the film tool of the demo videos (../platform/tools/demo-video) loads this file as it is.

/** Seconds that the camera moves, and with the still picture at the end. */
export const MOVE_S = 24;
export const SHOT_S = MOVE_S + 2;

/** The light of the picture at its beginning and its end, in minutes of the day: 17:42 to 18:06. */
const LIGHT = [17 * 60 + 42, 18 * 60 + 6] as const;

/** The middle of the pond on the ground (`POND`, `GROUND_Y`). */
export const MIDDLE = [-390.5, 17.2, 3] as const;

/**
 * Where the camera is round the middle: bearing in degrees from +x (north) towards +z (east), metres out and up; x and z of what it looks at and
 * how high that is; the angle of the picture from top to bottom, wide and upright. `goes`: how much of each a second, so that the move has no kink.
 */
const KEYS = [
  { at: 0, is: [82, 60, 5, -390.5, 3, 7.5, 27, 44], goes: [6.5, 0, 0, 0, 0, 0, 0.2, 0.2] },
  // Nearer to the water than a straight way out would be: a lamp stands 65 m from the middle, and here it stays behind the camera.
  { at: 8, is: [146, 62, 7.2, -390.5, 3, 8.6, 29, 46], goes: [7.6, 1.2, 0.8, 0, 0, 0.2, 0.3, 0.3] },
  { at: 14, is: [176, 78, 14, -390.5, 3, 10, 31, 48], goes: [2.5, 1.2, 1.6, 0, 0, 0, 0.3, 0.3] },
  { at: MOVE_S, is: [186, 88, 50, -232, 0, 6, 35, 52], goes: [0, 0, 0, 0, 0, 0, 0, 0] },
] as const;

export interface CinemaPose extends CameraPose {
  /** Vertical angle of the picture between the bars, not of the whole canvas. */
  fov: number;
}

/** The camera `seconds` after the beginning. Before it and after the move it stands still. */
export function cinemaPose(seconds: number, upright: boolean): CinemaPose {
  const t = Math.min(MOVE_S, Math.max(0, seconds));
  const next = Math.max(1, KEYS.findIndex((key) => key.at >= t));
  const [a, b] = [KEYS[next - 1]!, KEYS[next]!];
  const h = b.at - a.at;
  const s = (t - a.at) / h;
  // Through both keys at the speed of each, and with no pull at either: speed and turn never jump.
  const [bearing, out, up, lookX, lookZ, lookUp, wide, tall] = a.is.map((from, i) => {
    const by = b.is[i]! - from;
    return from + by * s ** 3 * (10 - 15 * s + 6 * s * s) + h * a.goes[i]! * (s - s ** 3 * (6 - 8 * s + 3 * s * s)) - h * b.goes[i]! * s ** 3 * (4 - 7 * s + 3 * s * s);
  }) as [number, number, number, number, number, number, number, number];
  const [x, y, z] = MIDDLE;
  const angle = (bearing * Math.PI) / 180;
  return {
    eye: [x + out * Math.cos(angle), y + up, z + out * Math.sin(angle)],
    target: [lookX, y + lookUp, lookZ],
    fov: upright ? tall : wide,
  };
}

/** The minute of the day whose light the picture has then. The clock of the simulation does not know of it. */
export function cinemaMinute(seconds: number): number {
  return LIGHT[0] + (LIGHT[1] - LIGHT[0]) * Math.min(1, Math.max(0, seconds / MOVE_S));
}
