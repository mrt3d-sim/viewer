import type { Camera, Vector3 } from 'three';
import { flightPath } from './flight';
import type { CameraPose } from './presets';

export const MAX_POLAR = 0.49 * Math.PI;
export const MIN_DISTANCE = 2;
export const MAX_DISTANCE = 250;
const EPSILON = 1e-6;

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
  flyTo(to: CameraPose, durationMs: number): void;
  cut(to: CameraPose): void;
  cancel(): void;
  step(now: number): void;
}

export function createCameraDriver(camera: Camera, controls: RigControls): CameraDriver {
  let flight: { path(t: number): CameraPose; durationMs: number; startedAt: number | null } | null = null;

  /**
   * controls.update() clamps to its limits, so each written pose widens them as far as it needs: the platform
   * preset (0.4956π) is flatter than MAX_POLAR, and an orbit that cancels a flight must not snap.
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

  return {
    get flying() {
      return flight !== null;
    },
    flyTo(to, durationMs) {
      const from = { eye: camera.position.toArray(), target: controls.target.toArray() };
      dropMomentum();
      write(from);
      flight = { path: flightPath(from, to), durationMs, startedAt: null };
    },
    cut(to) {
      flight = null;
      dropMomentum();
      write(to);
    },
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
