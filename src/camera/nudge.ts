import { Vector3 } from 'three';
import type { StationFacilityId } from '../assets/facilityIds';
import { FACILITY_BOXES, FACILITY_LAYOUT, inRect, type Vec3 } from '../scene/layout';
import { MAX_DISTANCE, MIN_DISTANCE } from './driver';
import { roomOf, standingAt } from './flight';
import { SAFE_Y, type CameraPose } from './presets';

/** DESIGN "Camera and input": one step of the toolbar or keyboard. */
export const ZOOM_STEP = 0.8;
export const ROTATE_STEP = Math.PI / 12;
/** Pan step as a share of the eye–target distance. */
export const PAN_STEP = 0.1;
export const NUDGE_MS = 240;
/** Cinematic orbit: about 100 s per turn. */
export const ORBIT_MS = 100_000;
/** Distance from a framed train, and the least from a framed facility. */
export const FRAME_M = 14;
/** Farthest distance from a framed facility: a 120 m row of screen doors does not fit. */
const FRAME_MAX_M = 45;

export type CameraCommand =
  | { type: 'zoom'; dir: 1 | -1 }
  | { type: 'rotate'; dir: 1 | -1 }
  | { type: 'pan'; x: number; z: number }
  | { type: 'orbit'; on: boolean };

const offset = ({ eye, target }: CameraPose): Vec3 => [eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/** `factor` < 1 moves the eye toward the target. */
export function zoomPose(p: CameraPose, factor: number): CameraPose {
  const o = offset(p);
  const d = Math.hypot(...o);
  const k = Math.min(MAX_DISTANCE, Math.max(MIN_DISTANCE, d * factor)) / d;
  return { eye: add(p.target, [o[0] * k, o[1] * k, o[2] * k]), target: p.target };
}

/** Turns the eye about the vertical axis through the target; positive = counter-clockwise seen from above. */
export function rotatePose(p: CameraPose, rad: number): CameraPose {
  const [x, y, z] = offset(p);
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return { eye: add(p.target, [x * c + z * s, y, -x * s + z * c]), target: p.target };
}

/** A turn ends this far before a wall. */
const WALL_GAP_M = 0.25;
const TURN_PARTS = 30;
const SIGHT_PARTS = 50;

const round = (gap: number): [number, number][] => [[0, 0], [gap, 0], [-gap, 0], [0, gap], [0, -gap]];

/** What stays true during a turn, if it was true before it: by the full gap, else at least without one. */
const KEPT: readonly ((p: CameraPose) => boolean)[] = [
  ...[WALL_GAP_M, 0].flatMap((gap) => [
    // The eye is in a room, that far off its walls,
    ({ eye: [x, y, z] }: CameraPose) => round(gap).every(([a, b]) => roomOf({ x: x + a, y, z: z + b }) !== null),
    // and off what stands there.
    ({ eye: [x, y, z] }: CameraPose) => !standingAt(y).some((r) => inRect(r, x, z, -gap)),
  ]),
  // No corner of the room lies before what it looks at.
  ({ eye, target }) => {
    const [from, to] = [new Vector3(...eye), new Vector3(...target)];
    return Array.from({ length: SIGHT_PARTS }, (_, i) => from.clone().lerp(to, i / SIGHT_PARTS)).every((at) => roomOf(at) !== null);
  },
];

/** `rotatePose`, but no further than the walls let it. */
export function turnPose(p: CameraPose, rad: number): CameraPose {
  const kept = KEPT.filter((holds) => holds(p));
  let turned = p;
  for (let i = 1; i <= TURN_PARTS; i++) {
    const next = rotatePose(p, (rad * i) / TURN_PARTS);
    if (!kept.every((holds) => holds(next))) break;
    turned = next;
  }
  return turned;
}

/** Moves eye and target together on the ground plane: `x` to the screen's right, `z` forward, in steps of PAN_STEP × distance. */
export function panPose(p: CameraPose, x: number, z: number): CameraPose {
  const o = offset(p);
  const flat = Math.hypot(o[0], o[2]) || 1;
  const step = Math.hypot(...o) * PAN_STEP;
  const fwd: Vec3 = [-o[0] / flat, 0, -o[2] / flat];
  const right: Vec3 = [-fwd[2], 0, fwd[0]];
  const move: Vec3 = [(right[0] * x + fwd[0] * z) * step, 0, (right[2] * x + fwd[2] * z) * step];
  return { eye: add(p.eye, move), target: add(p.target, move) };
}

export function raisePose({ eye, target }: CameraPose, m: number): CameraPose {
  return { eye: add(eye, [0, m, 0]), target: add(target, [0, m, 0]) };
}

/** Looks at `center` from FRAME_M away, keeping the current horizontal bearing and a slight downward look. */
export function framePose(center: Vec3, from: CameraPose): CameraPose {
  const o = offset(from);
  const flat = Math.hypot(o[0], o[2]) || 1;
  const h = FRAME_M * 0.9;
  return { eye: [center[0] + (o[0] / flat) * h, center[1] + FRAME_M * 0.35, center[2] + (o[2] / flat) * h], target: center };
}

/** Turn off a facility's front, so that a stair runs up and away from its popover, which opens to the upper right. */
const LEAN = (35 * Math.PI) / 180;

/** Leaning the other way keeps ESC-P1, which stands beside it, from hiding the steps of STR-P1. */
const LEAN_OTHER_WAY: ReadonlySet<StationFacilityId> = new Set(['STR-P1']);

/**
 * Yaw (0 = +Z) of the side a facility is used from: a stair's foot, a lift's door, the unpaid gate side. Screen doors
 * are seen along their line from the south end, so the stairs and escalators in the middle of the platform do not
 * stand in front of them (batch 2 review).
 */
function viewYaw(id: StationFacilityId): number {
  const { kind, position, rotationDeg } = FACILITY_LAYOUT[id];
  const turn = (rotationDeg * Math.PI) / 180;
  if (kind === 'gate') return (Math.sign(position[0]) * Math.PI) / 2;
  if (kind === 'psd') return -Math.PI / 2;
  return (kind === 'lift' ? turn : turn - Math.PI / 2) + (LEAN_OTHER_WAY.has(id) ? LEAN : -LEAN);
}

/**
 * A facility seen from its front and from above the station (SAFE_Y): the shell is cut away there, so no floor, wall
 * or canopy hides it or holds the eye. Far enough away for its whole box.
 */
export function frameFacility(id: StationFacilityId): CameraPose {
  const { centre, size } = FACILITY_BOXES[id];
  const d = Math.min(FRAME_MAX_M, Math.max(FRAME_M, Math.hypot(...size) * 1.7));
  const up = Math.max(SAFE_Y - centre[1], d * 0.62);
  const h = Math.max(Math.sqrt(Math.max(0, d * d - up * up)), up * 0.8);
  const yaw = viewYaw(id);
  return { eye: [centre[0] + Math.sin(yaw) * h, centre[1] + up, centre[2] + Math.cos(yaw) * h], target: centre };
}
