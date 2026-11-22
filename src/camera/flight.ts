import { CurvePath, LineCurve3, QuadraticBezierCurve3, Vector3, type Curve } from 'three';
import { BOX_LENGTH, BOX_WIDTH, CONCOURSE_LENGTH, CONCOURSE_Y, RAIL_Y, STREET_Y, type Vec3 } from '../scene/layout';
import { SAFE_Y, type CameraPose } from './presets';

/** DESIGN "Motion": camera fly-in and camera preset. */
export const FLY_IN_MS = 2400;
export const PRESET_MS = 1200;

/** SHELL-platform-ceiling underside and SHELL-concourse-ceiling underside (dist/shell.glb). */
const PLATFORM_CEILING_Y = 4.97;
const CONCOURSE_CEILING_Y = 10.5;
/** Height for leaving a level sideways: over trains and screen doors, under that level's ceiling. */
const PLATFORM_EXIT_Y = 4.4;
const CONCOURSE_EXIT_Y: [number, number] = [8, 10];
/** SHELL-*-walls: 0.3 m inward from the box (dist/shell.glb). */
const WALL_M = 0.3;
const CORNER_M = 4;
/** Vertical legs stand far enough out that a rounded corner is still outside the side wall. */
const SHAFT_Z = BOX_WIDTH / 2 + CORNER_M + 1;

type Zone = 'platform' | 'concourse' | 'above' | 'slab';

export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

function zoneOf(y: number): Zone {
  if (y <= PLATFORM_CEILING_Y) return 'platform';
  if (y < CONCOURSE_Y) return 'slab';
  if (y <= CONCOURSE_CEILING_Y) return 'concourse';
  return y < STREET_Y ? 'slab' : 'above';
}

/** True in the two clear rooms, where the solid shell is what to look at; false outside and within slabs and walls. */
export function inStation({ x, y, z }: Vector3): boolean {
  if (Math.abs(z) >= BOX_WIDTH / 2 - WALL_M) return false;
  const zone = zoneOf(y);
  if (zone === 'concourse') return Math.abs(x) < CONCOURSE_LENGTH / 2 - WALL_M;
  return zone === 'platform' && y > RAIL_Y && Math.abs(x) < BOX_LENGTH / 2 - WALL_M;
}

/** Points from an eye to its place on the safe-height leg; indoors that is out through the side of the box. */
function climb(eye: Vec3, side: number): Vector3[] {
  const [x, y, z] = eye;
  const start = new Vector3(x, y, z);
  if (y >= SAFE_Y) return [start];
  if (y >= STREET_Y || Math.abs(z) >= SHAFT_Z) return [start, new Vector3(x, SAFE_Y, z)];
  const [low, high] = CONCOURSE_EXIT_Y;
  const exitY = y < CONCOURSE_Y ? PLATFORM_EXIT_Y : Math.min(high, Math.max(low, y));
  return [
    start,
    new Vector3(x, exitY, z),
    new Vector3(x, exitY, side * SHAFT_Z),
    new Vector3(x, SAFE_Y, side * SHAFT_Z),
  ];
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
 * Eased pose at t in [0, 1]. A flight within one level is straight. Between levels it leaves over the trains
 * through the side wall, goes up to SAFE_Y, across, then down, so it never passes through a floor or ceiling.
 */
export function flightPath(from: CameraPose, to: CameraPose): (t: number) => CameraPose {
  const a = new Vector3(...from.eye);
  const b = new Vector3(...to.eye);
  const zone = zoneOf(a.y);
  const straight = zone !== 'slab' && zone === zoneOf(b.y);
  const side = b.z < 0 ? -1 : 1;
  const curve =
    straight || a.equals(b)
      ? new LineCurve3(a, b)
      : roundedPath([...climb(from.eye, side), ...climb(to.eye, side).reverse()]);
  const targetFrom = new Vector3(...from.target);
  const targetTo = new Vector3(...to.target);

  return (t) => {
    if (t <= 0) return from;
    if (t >= 1) return to;
    const k = easeInOutCubic(t);
    return { eye: curve.getPointAt(k).toArray(), target: targetFrom.clone().lerp(targetTo, k).toArray() };
  };
}
