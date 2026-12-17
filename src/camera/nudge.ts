import type { Vec3 } from '../scene/layout';
import { MAX_DISTANCE, MIN_DISTANCE } from './driver';
import type { CameraPose } from './presets';

/** DESIGN "Camera and input": one step of the toolbar or keyboard. */
export const ZOOM_STEP = 0.8;
export const ROTATE_STEP = Math.PI / 12;
/** Pan step as a share of the eye–target distance. */
export const PAN_STEP = 0.1;
export const NUDGE_MS = 240;
/** Cinematic orbit: about 100 s per turn. */
export const ORBIT_MS = 100_000;
/** Distance from a framed object (panel click on a train or facility without a view of its own). */
export const FRAME_M = 14;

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

/** Looks at `center` from FRAME_M away, keeping the current horizontal bearing and a slight downward look. */
export function framePose(center: Vec3, from: CameraPose): CameraPose {
  const o = offset(from);
  const flat = Math.hypot(o[0], o[2]) || 1;
  const h = FRAME_M * 0.9;
  return { eye: [center[0] + (o[0] / flat) * h, center[1] + FRAME_M * 0.35, center[2] + (o[2] / flat) * h], target: center };
}
