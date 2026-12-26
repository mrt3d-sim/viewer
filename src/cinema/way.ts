import { MathUtils } from 'three';
import type { Vec3 } from '../scene/layout';
import { between, cinemaPose, MIDDLE, type CinemaPose } from './shot';

const { clamp, degToRad, euclideanModulo, radToDeg, smootherstep } = MathUtils;

/** Where the camera is and looks: degrees from +x (north) towards +z (east), and up; `fov` is the angle of the picture between the bars. */
export interface Stand {
  eye: Vec3;
  yaw: number;
  pitch: number;
  fov: number;
}

/** Seconds of the way in, and of the way back, from near by and from far away. */
const WAY_S = [5, 7] as const;
/** Metres over the ground of the streets half way: over the bus station, the lamps and the palms. */
const OVER_M = 26;
/** Half the width of the road that is free of buildings all along (streetObjects.test.ts), less ten metres. */
const ROAD_M = 16;
/** From a pavement it climbs over the car lanes, clear of the lamps at the kerb. */
const LANE_M = 13;
/** As far as that is from a pavement: pulled there from the far side of the pond, it would fly at the column. */
const ASIDE_M = 12;
/** Degrees it looks down on the road while it turns up there, wide and upright: level, the walls beside the road would fill the picture. */
const DOWN = [25, 20] as const;

export const turned = (degrees: number): number => euclideanModulo(degrees + 180, 360) - 180;

export function directionOf(from: readonly number[], to: readonly number[]): { yaw: number; pitch: number } {
  const [x, y, z] = to.map((v, i) => v - from[i]!) as Vec3;
  return { yaw: radToDeg(Math.atan2(z, x)), pitch: radToDeg(Math.atan2(y, Math.hypot(x, z))) };
}

/** Round the middle of the pond: the bearing in degrees, metres out and up. */
function round([x, y, z]: Vec3): Vec3 {
  return [radToDeg(Math.atan2(z - MIDDLE[2], x - MIDDLE[0])), Math.hypot(x - MIDDLE[0], z - MIDDLE[2]), y - MIDDLE[1]];
}

/** The place over the road that is over a place in the station, or beside a building. */
export function above([x, y, z]: Vec3): Vec3 {
  return [clamp(x, -460, 120), Math.max(y, MIDDLE[1] + OVER_M), clamp(z, -ROAD_M, ROAD_M)];
}

export interface Way {
  seconds: number;
  /** `t` seconds after it left `from`. */
  at(t: number): CinemaPose;
}

/**
 * From where the camera is to the shot at `second`, the first or the last: over what stands on the road, and there with the speed and the turn that
 * the shot has then. The way back is the way from the last second, played backwards.
 */
export function way(from: Stand, second: number, upright: boolean): Way {
  const shot = (s: number): number[] => {
    const { eye, fov } = cinemaPose(s, upright);
    return [...round(eye), fov];
  };
  const { eye: there, target } = cinemaPose(second, upright);
  const [a, b, soon] = [[...round(from.eye), from.fov], shot(second), shot(second + 1e-3)];
  const arrives = b.map((v, i) => (soon[i]! - v) / 1e-3);
  const swing = turned(b[0]! - a[0]!);
  const seconds = clamp(3.6 + (Math.abs(a[1]! - b[1]!) + degToRad(Math.abs(swing)) * 60) / 135, ...WAY_S);

  // Which part of the time each takes. Far away it keeps to the road and goes round the pond only when that is near.
  const into = second === 0;
  const far = smootherstep(a[1]!, 80, 180);
  const [nearer, rounds] = into ? [0.8, 0.38 * far] : [1, 0.6 * far];
  // Up there soon, and until it is past the bus station. The way back comes down in one with the end of the shot, which is higher.
  const [falls, lands] = into ? [0.5, 1] : [0.3, 0.9];
  const lift = Math.max(0, OVER_M - a[2]! + (a[2]! - b[2]!) * 0.16);
  const aside = clamp(clamp(from.eye[2], -LANE_M, LANE_M) - from.eye[2], -ASIDE_M, ASIDE_M);

  // The way back leads past what the shot looks at last: it looks there, but far behind it.
  const look = there.map((v, i) => v + (target[i]! - v) * (into ? 1 : 20));
  const start = directionOf(from.eye, look);
  let turn = turned(from.yaw - start.yaw);
  // Nearly half round: over the road, not past the wall behind its back; from the middle past the trees in the east, not past the blank wall of the mall.
  const wall = from.eye[2] > LANE_M ? 90 : -90;
  if (Math.abs(turn) > 150 && Math.abs(turned(start.yaw + turn / 2 - wall)) < 90) turn -= 360 * Math.sign(turn);
  const dip = from.pitch - start.pitch;
  // Half of it where it looks down already.
  const down = DOWN[upright ? 1 : 0] * Math.min(1, Math.abs(turn) / 90) * (1 - 0.5 * clamp(-from.pitch / 25, 0, 1));

  return {
    seconds,
    at(t) {
      const s = clamp(t / seconds, 0, 1);
      const part = (i: number, to: number, begins: number, ends: number): number =>
        between(a[i]!, to, (ends - begins) * seconds, 0, arrives[i]!, clamp((s - begins) / (ends - begins), 0, 1));
      const bearing = degToRad(part(0, a[0]! + swing, rounds, 1));
      const out = part(1, b[1]!, 0, nearer);
      const air = smootherstep(s, 0, 0.4) - smootherstep(s, falls, lands);
      const eye: Vec3 = [MIDDLE[0] + out * Math.cos(bearing), MIDDLE[1] + part(2, b[2]!, 0, 1) + lift * air, MIDDLE[2] + out * Math.sin(bearing) + aside * air];
      const own = 1 - smootherstep(s, 0, 0.7);
      const nod = smootherstep(s, 0, 0.35) - smootherstep(s, 0.35, 0.7);
      const ahead = directionOf(eye, look);
      const [yaw, pitch] = [degToRad(ahead.yaw + turn * own), degToRad(ahead.pitch + dip * own - down * nod)];
      return {
        eye,
        target: [eye[0] + Math.cos(yaw) * Math.cos(pitch), eye[1] + Math.sin(pitch), eye[2] + Math.sin(yaw) * Math.cos(pitch)],
        fov: part(3, b[3]!, 0, 1),
      };
    },
  };
}
