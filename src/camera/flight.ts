import { CurvePath, LineCurve3, MathUtils, QuadraticBezierCurve3, Vector3, type Curve, type Vector3Like } from 'three';
import {
  BOX_CENTRE_X,
  BOX_LENGTH,
  BOX_WIDTH,
  CONCOURSE_PUBLIC,
  CONCOURSE_Y,
  PASSAGES,
  RAIL_Y,
  HALL_COLUMNS,
  HALL_ROOMS,
  PARTITIONS,
  PLATFORM_COLUMNS,
  PLATFORM_EDGE,
  PLATFORM_ENDS,
  PLATFORM_FACILITIES,
  PLATFORM_LENGTH,
  PLATFORM_SIDES,
  STREET_Y,
  TRACK_Z,
  VOIDS,
  WELLS,
  inRect,
  type EntranceLetter,
  type Rect,
  type Vec3,
} from '../scene/layout';
import { SAFE_Y, type CameraPose } from './presets';

/** DESIGN "Motion": camera fly-in and camera preset. */
export const FLY_IN_MS = 2400;
export const PRESET_MS = 1200;

/** The blades under the closed ceiling over the platform (platform_height 3.4), the panels over the tracks (trackway_height 5.0) and the beams of the hall (hall_height 3.1). */
const PLATFORM_CEILING_Y = 3.3;
const TRACKWAY_CEILING_Y = 4.95;
const CONCOURSE_CEILING_Y = 11.1;
/** Height for leaving a level sideways: over trains and screen doors, under that level's ceiling. */
const PLATFORM_EXIT_Y = 3.05;
const CONCOURSE_EXIT_Y: [number, number] = [10, 10.8];
/** SHELL-*-walls: 0.3 m inward from the box (dist/shell.glb). */
const WALL_M = 0.3;
const CORNER_M = 4;
/** Vertical legs stand far enough out that a rounded corner is still outside the side wall. */
const SHAFT_Z = BOX_WIDTH / 2 + CORNER_M + 1;
const BOX_X: [number, number] = [BOX_CENTRE_X - BOX_LENGTH / 2, BOX_CENTRE_X + BOX_LENGTH / 2];

type Zone = 'platform' | 'concourse' | 'above' | 'slab';
/** A clear room of the station: the platform level, the public concourse, or the passage of an entrance. */
export type Room = 'platform' | 'concourse' | EntranceLetter;

const PASSAGE_ROOMS = Object.entries(PASSAGES) as [EntranceLetter, readonly Rect[]][];

export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

function zoneOf(y: number): Zone {
  if (y <= TRACKWAY_CEILING_Y) return 'platform';
  if (y < CONCOURSE_Y) return 'slab';
  if (y <= CONCOURSE_CEILING_Y) return 'concourse';
  return y < STREET_Y ? 'slab' : 'above';
}

function passageOf(x: number, z: number): EntranceLetter | null {
  for (const [letter, rects] of PASSAGE_ROOMS) if (rects.some((r) => inRect(r, x, z))) return letter;
  return null;
}

/** The room at the foot of the escalator or stair the eye is on between two levels, up to where a street view begins. */
export function shaftOf({ x, y, z }: Vector3): Room | null {
  if (y > CONCOURSE_CEILING_Y && y < STREET_EYE_Y[0]) return WELLS.some((r) => inRect(r, x, z)) ? passageOf(x, z) : null;
  return y > PLATFORM_CEILING_Y && y < CONCOURSE_Y && VOIDS.some((r) => inRect(r, x, z)) ? 'platform' : null;
}

/** The room the eye is in; null outside, within slabs and walls, and in back-of-house space. */
export function roomOf({ x, y, z }: Vector3Like): Room | null {
  const zone = zoneOf(y);
  if (zone === 'concourse') {
    if (CONCOURSE_PUBLIC.some((r) => inRect(r, x, z))) return 'concourse';
    return passageOf(x, z);
  }
  const inBox = x > BOX_X[0] + WALL_M && x < BOX_X[1] - WALL_M && Math.abs(z) < BOX_WIDTH / 2 - WALL_M;
  const underCeiling = y <= PLATFORM_CEILING_Y || Math.abs(x) > PLATFORM_LENGTH / 2 || Math.abs(z) > PLATFORM_EDGE;
  return zone === 'platform' && y > RAIL_Y && inBox && underCeiling ? 'platform' : null;
}

/**
 * Pavement round entrances A and B (A from the crossing at x −189 to the end of its house at −142; the house of B x 23…39,
 * z −51…−24, a margin added) and the middle of the road round entrance C, at pedestrian eye heights.
 */
const STREET_AREAS: readonly Rect[] = [
  { x: [-206, -118], z: [-45, -2] },
  { x: [5, 62], z: [-65, -2] },
  { x: [-170, -112], z: [-14, 14] },
];
/** Pedestrian eye heights over the pavement, which lies 0.45 m under STREET_Y. Below SAFE_Y, where framed facilities and flights need the cutaway. */
export const STREET_EYE_Y: [number, number] = [STREET_Y + 0.7, STREET_Y + 3.5];
/** Farthest a street view goes from what it looks at (assumption, by eye). */
export const STREET_MAX_M = 40;

/** The sides of a train at the platform, 1.41 m from the middle of its track (../assets ratangga-middle). */
const TRAIN_SIDES: readonly Rect[] = Object.values(TRACK_Z).flatMap((z) => [z - 1.41, z + 1.41].map((side) => ({ x: [-60, 60], z: [side - 0.1, side + 0.1] })));
/** What a flight along the platform goes round. */
const IN_THE_WAY: readonly Rect[] = [...PLATFORM_FACILITIES, ...PARTITIONS, ...PLATFORM_COLUMNS, ...PLATFORM_ENDS];
const ON_PLATFORM: readonly Rect[] = [...IN_THE_WAY, ...PLATFORM_SIDES, ...TRAIN_SIDES];
const ON_CONCOURSE: readonly Rect[] = [...HALL_ROOMS, ...HALL_COLUMNS];
/** The bus station, as wide as its leaning walls are at eye height, the houses of Entrances A and B, and Plaza Indonesia beside A. */
const IN_STREET: readonly Rect[] = [
  { x: [-291, -152], z: [-2.95, 2.15] },
  { x: [-166.1, -142.3], z: [-25.1, -19.6] },
  { x: [23.1, 39.3], z: [-51.2, -23.8] },
  { x: [-194.1, -161.2], z: [-54, -27] },
  { x: [-161.2, -125.7], z: [-54, -32.5] },
];

/** What stands in the way of an eye at this height, besides the walls of its room. */
export function standingAt(y: number): readonly Rect[] {
  const zone = zoneOf(y);
  if (zone === 'platform') return ON_PLATFORM;
  if (zone === 'concourse') return ON_CONCOURSE;
  return y < SAFE_Y ? IN_STREET : [];
}

/** The pavement whose street view this is: an eye at a pedestrian's height there, looking at something near on it; null for any other pose. */
export function streetAt({ eye, target }: CameraPose): Rect | null {
  if (eye[1] < STREET_EYE_Y[0] || eye[1] > STREET_EYE_Y[1] || target[1] > SAFE_Y) return null;
  if (Math.hypot(eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]) > STREET_MAX_M) return null;
  return STREET_AREAS.find((r) => inRect(r, eye[0], eye[2]) && inRect(r, target[0], target[2])) ?? null;
}

/** How far to move eye and target together, so the view does not turn: the eye stays over the ground, the target by the entrance and no higher than its roof. */
export function streetShift(area: Rect, { eye, target }: CameraPose): Vec3 {
  return [
    MathUtils.clamp(target[0], ...area.x) - target[0],
    Math.max(STREET_EYE_Y[0] - eye[1], Math.min(0, SAFE_Y - target[1])),
    MathUtils.clamp(target[2], ...area.z) - target[2],
  ];
}

/** Between two eyes in one room lie no wall, no lower ceiling and nothing solid. Screen doors and the sides of a train do not count: people walk through there. */
function clearBetween(a: Vector3, b: Vector3): boolean {
  const solid = a.y < CONCOURSE_Y ? IN_THE_WAY : ON_CONCOURSE;
  const parts = Math.ceil(a.distanceTo(b) / 0.2);
  return Array.from({ length: parts }, (_, i) => a.clone().lerp(b, i / parts)).every((at) => roomOf(at) !== null && !solid.some((r) => inRect(r, at.x, at.z, -0.2)));
}

/**
 * Points from an eye to its place on the safe-height leg. In the box's platform level or public concourse that
 * is out through the nearer side of the box, away from what stands in the middle; from a passage, a slab or outside, straight up (the cutaway hides the
 * passage ceiling and the street once the eye has left the room).
 */
function climb([x, y, z]: Vec3): Vector3[] {
  const side = z < 0 ? -1 : 1;
  const start = new Vector3(x, y, z);
  if (y >= SAFE_Y) return [start];
  const room = roomOf(start);
  if (room !== 'platform' && room !== 'concourse') return [start, new Vector3(x, SAFE_Y, z)];
  const [low, high] = CONCOURSE_EXIT_Y;
  const exitY = room === 'platform' ? PLATFORM_EXIT_Y : Math.min(high, Math.max(low, y));
  return [
    start,
    new Vector3(x, exitY, z),
    new Vector3(x, exitY, side * SHAFT_Z),
    new Vector3(x, SAFE_Y, side * SHAFT_Z),
  ];
}

/** Over the road, this far from its middle, no building stands (streetObjects.test.ts). */
const ROAD_Z = 24;

/** The place over the road that an eye beside it goes to first: a straight line from there leads through buildings. */
function toRoad([x, y, z]: Vec3): Vector3[] {
  return y < STREET_Y || Math.abs(z) <= ROAD_Z ? [] : [new Vector3(x, Math.max(y, SAFE_Y), Math.sign(z) * ROAD_Z)];
}

function roundedPath(waypoints: Vector3[]): Curve<Vector3> {
  const points = waypoints.filter((p, i) => i === 0 || !p.equals(waypoints[i - 1]!));
  const path = new CurvePath<Vector3>();
  let at = points[0]!;
  for (let i = 1; i < points.length - 1; i++) {
    const [prev, corner, next] = [points[i - 1]!, points[i]!, points[i + 1]!];
    const toPrev = prev.clone().sub(corner);
    const toNext = next.clone().sub(corner);
    const radius = Math.min(CORNER_M, toPrev.length() / 2, toNext.length() / 2);
    const enter = toPrev.setLength(radius).add(corner);
    const leave = toNext.setLength(radius).add(corner);
    if (!at.equals(enter)) path.add(new LineCurve3(at, enter));
    path.add(new QuadraticBezierCurve3(enter, corner, leave));
    at = leave;
  }
  path.add(new LineCurve3(at, points[points.length - 1]!));
  return path;
}

/**
 * Eased pose at t in [0, 1]. A flight within one room where nothing stands in between, or above the street, is straight, but one
 * from or to a street view beside the road goes over the road. Otherwise it leaves
 * its room (sideways out of the box, or up out of a passage), crosses at SAFE_Y, then comes down the same way
 * into the other, so it never passes through a floor, ceiling or wall of a room it is in.
 */
export function flightPath(from: CameraPose, to: CameraPose): (t: number) => CameraPose {
  const a = new Vector3(...from.eye);
  const b = new Vector3(...to.eye);
  const room = roomOf(a);
  const streets = (streetAt(from) ?? streetAt(to)) !== null && a.distanceTo(b) > STREET_MAX_M;
  const [off, on] = streets ? [toRoad(from.eye), toRoad(to.eye)] : [[], []];
  const straight = !off.length && !on.length && (room !== null ? room === roomOf(b) && clearBetween(a, b) : zoneOf(a.y) === 'above' && zoneOf(b.y) === 'above');
  const curve =
    straight || a.equals(b)
      ? new LineCurve3(a, b)
      : roundedPath([...climb(from.eye), ...off, ...on, ...climb(to.eye).reverse()]);
  const targetFrom = new Vector3(...from.target);
  const targetTo = new Vector3(...to.target);

  return (t) => {
    if (t <= 0) return from;
    if (t >= 1) return to;
    const k = easeInOutCubic(t);
    return { eye: curve.getPointAt(k).toArray(), target: targetFrom.clone().lerp(targetTo, k).toArray() };
  };
}
