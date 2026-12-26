import { MathUtils, Vector3 } from 'three';
import { roomOf, shaftOf, standingAt } from '../camera/flight';
import { inRect, type Vec3 } from '../scene/layout';
import { isFree } from '../world/labelPlaces';
import { cinemaPose, SHOT_S, type CinemaPose } from './shot';
import { above, way, type Stand } from './way';

/** So long the camera moves where it is before the picture melts into the same move over the streets, and again at the end of the way back. Longer, and it would have turned away from the open model. */
const HERE_S = 0.8;
/** Farthest it goes there in a room, in metres: people stand a metre from the eye of a view (EYE_CLEAR_M). */
const ROOM_M = 0.6;
/** Over the streets it goes farther, and needs this much room before it. */
const OPEN_M = 20;
/** From its eye to what stands in the room. */
const CLEAR_M = 0.5;

export interface Place extends Stand {
  /** Over the ground, with the streets in the picture. */
  outside: boolean;
}

export interface Step extends CinemaPose {
  /** Over the streets; else where the camera was. */
  streets: boolean;
  /** How much of the frame is still the visitor's own, 1 … 0. */
  own: number;
}

export interface Trip {
  seconds: number;
  at(t: number): Step;
}

/** How far an eye can go that way in the room or on the stairs it is in, or under a roof of the streets; in the open model nothing stops it. */
function freeMetres(from: Vector3, along: Vector3, outside: boolean): number {
  const roomAt = (at: Vector3) => roomOf(at) ?? shaftOf(at);
  const room = roomAt(from);
  const at = new Vector3();
  if (!room) return !outside || isFree([from.toArray(), at.copy(from).addScaledVector(along, OPEN_M).toArray()]) ? Infinity : 0;
  for (let m = 0.1; m <= ROOM_M; m += 0.1) {
    at.copy(from).addScaledVector(along, m + CLEAR_M);
    if (roomAt(at) !== room || standingAt(at.y).some((r) => inRect(r, at.x, at.z))) return m - 0.1;
  }
  return ROOM_M;
}

/**
 * From where the camera is to a second of the shot. With the streets in the picture and nothing before it, it is one flight. From everywhere else
 * a straight one would show the open model and then an empty sky: so it begins to move where it is, and goes on over that place.
 */
function leg(from: Place, second: number, upright: boolean): Trip {
  const own = (t: number, seconds: number): number => 1 - MathUtils.smootherstep(t, 0, seconds);
  const straight = way(from, second, upright);
  if (from.outside && isFree(Array.from({ length: 101 }, (_, i) => straight.at((straight.seconds * i) / 100).eye))) {
    return { seconds: straight.seconds, at: (t) => ({ ...straight.at(t), streets: true, own: own(t, straight.seconds) }) };
  }
  const { seconds, at } = way({ ...from, eye: above(from.eye) }, second, upright);
  const [eye, begins] = [new Vector3(...from.eye), new Vector3(...at(0).eye)];
  const moves = new Vector3(...at(HERE_S).eye).sub(begins);
  const share = Math.min(1, freeMetres(eye, moves.clone().normalize(), from.outside) / moves.length());
  return {
    seconds,
    at(t) {
      const pose = { ...at(t), own: own(t, seconds) };
      if (t >= HERE_S) return { ...pose, streets: true };
      const here = new Vector3(...pose.eye).sub(begins).multiplyScalar(share).add(eye);
      return { ...pose, eye: here.toArray(), target: pose.target.map((v, i) => v - pose.eye[i]! + here.getComponent(i)) as Vec3, streets: false };
    },
  };
}

/** The way in, the shot, and the way back to `home`. `linked`: the page opens with the shot itself. */
export function trip(start: Place, home: Place, upright: boolean, linked: boolean): Trip {
  const there = leg(start, 0, upright);
  const back = leg(home, SHOT_S, upright);
  const begins = linked ? 0 : there.seconds;
  const ends = begins + SHOT_S;
  return {
    seconds: ends + back.seconds,
    at(t) {
      if (t < begins) return there.at(t);
      if (t < ends) return { ...cinemaPose(t - begins, upright), streets: true, own: 0 };
      return back.at(ends + back.seconds - t);
    },
  };
}
