import { Vector3, type Camera } from 'three';
import { flightPath, inStation, onSameStreet, onStreet } from './flight';
import type { Vec3 } from '../scene/layout';
import type { CameraPose } from './presets';

export const MAX_POLAR = 0.49 * Math.PI;
export const MIN_DISTANCE = 2;
export const MAX_DISTANCE = 250;
const EPSILON = 1e-6;
const ARRIVED_M = 1e-3;

/** The part of OrbitControls that the driver uses. */
export interface RigControls {
  target: Vector3;
  minDistance: number;
  maxDistance: number;
  maxPolarAngle: number;
  enableDamping: boolean;
  update(): unknown;
}

export interface CameraDriver {
  readonly flying: boolean;
  /** Open on every flight but a walk on one pavement, and wherever the eye is neither in one of the station's rooms nor on the street by A or B. */
  readonly cutaway: boolean;
  flyTo(to: CameraPose, durationMs: number): void;
  /** A short straight eased move (toolbar, keys, orbit) that leaves the cutaway to the room the eye is in. */
  glide(to: CameraPose, durationMs: number): void;
  /** Where the camera is going: the end of the current move, or where it is. */
  goal(): CameraPose;
  cut(to: CameraPose): void;
  cancel(): void;
  step(now: number): void;
}

const scratch = new Vector3();

const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;
const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export function lerpPose(a: CameraPose, b: CameraPose, t: number): CameraPose {
  return { eye: lerp3(a.eye, b.eye, t), target: lerp3(a.target, b.target, t) };
}

export function createCameraDriver(camera: Camera, controls: RigControls): CameraDriver {
  let flight: {
    path(t: number): CameraPose;
    durationMs: number;
    startedAt: number | null;
    /** Leaves the cutaway to where the eye is. */
    solid: boolean;
    to: CameraPose;
  } | null = null;

  /**
   * controls.update() clamps to its limits, so each written pose widens them as far as it needs: a landed pose
   * must not shift, and an orbit that cancels a flight mid-way must not snap.
   */
  function write({ eye, target }: CameraPose): void {
    camera.position.set(...eye);
    controls.target.set(...target);
    const distance = camera.position.distanceTo(controls.target);
    const polar = Math.acos((camera.position.y - controls.target.y) / distance);
    controls.minDistance = Math.min(MIN_DISTANCE, distance);
    controls.maxDistance = Math.max(MAX_DISTANCE, distance);
    controls.maxPolarAngle = polar > MAX_POLAR ? polar + EPSILON : MAX_POLAR;
    camera.lookAt(controls.target);
    camera.updateMatrixWorld();
  }

  /** An undamped update is the controls' only public way to zero leftover rotate and pan momentum. */
  function dropMomentum(): void {
    const damped = controls.enableDamping;
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = damped;
  }

  function isAt({ eye, target }: CameraPose): boolean {
    return (
      camera.position.distanceTo(scratch.set(...eye)) < ARRIVED_M &&
      controls.target.distanceTo(scratch.set(...target)) < ARRIVED_M
    );
  }

  function cut(to: CameraPose): void {
    flight = null;
    dropMomentum();
    write(to);
  }

  return {
    get flying() {
      return flight !== null;
    },
    get cutaway() {
      return (flight !== null && !flight.solid) || (!inStation(camera.position) && !onStreet(camera.position));
    },
    flyTo(to, durationMs) {
      // Choosing the preset the camera is on is no flight, so the cutaway does not open for it.
      if (isAt(to)) {
        cut(to);
        return;
      }
      const from = { eye: camera.position.toArray(), target: controls.target.toArray() };
      dropMomentum();
      write(from);
      flight = { path: flightPath(from, to), durationMs, startedAt: null, solid: onSameStreet(camera.position, scratch.set(...to.eye)), to };
    },
    glide(to, durationMs) {
      const from = { eye: camera.position.toArray(), target: controls.target.toArray() };
      dropMomentum();
      write(from);
      flight = { path: (t) => lerpPose(from, to, easeOutCubic(t)), durationMs, startedAt: null, solid: true, to };
    },
    goal() {
      return flight?.to ?? { eye: camera.position.toArray(), target: controls.target.toArray() };
    },
    cut,
    cancel() {
      flight = null;
    },
    step(now) {
      if (flight) {
        flight.startedAt ??= now;
        const t = Math.min(1, (now - flight.startedAt) / flight.durationMs);
        write(flight.path(t));
        if (t === 1) flight = null;
      }
      // Orbit updates move the camera too; the popup tracker projects before the renderer refreshes matrices.
      camera.updateMatrixWorld();
    },
  };
}
