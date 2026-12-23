import { Vector3, type Camera } from 'three';
import { flightPath, roomOf, shaftOf, STREET_MAX_M, streetAt, streetShift, type Room } from './flight';
import type { Rect, Vec3 } from '../scene/layout';
import type { CameraPose } from './presets';

export const MAX_POLAR = 0.49 * Math.PI;
export const MIN_DISTANCE = 2;
export const MAX_DISTANCE = 250;
const EPSILON = 1e-6;
const ARRIVED_M = 1e-3;
/** Zooming out that goes on after this long a rest is a new gesture (assumption): one swipe on a trackpad keeps sending events. */
const ZOOM_REST_MS = 250;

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
  /**
   * Open on every flight but a walk on one pavement, and wherever the eye is neither in one of the station's rooms nor in a
   * street view. A street view lasts, however it is turned, moved or zoomed by hand, until a flight or cut elsewhere or a
   * second zoom-out at its edge.
   */
  readonly cutaway: boolean;
  /** In a street view. */
  readonly street: boolean;
  /** The room the eye is in. On the stairs between two levels it is the one it came from, so a view from outside stays open over them. */
  readonly room: Room | null;
  flyTo(to: CameraPose, durationMs: number): void;
  /** A short straight eased move (toolbar, keys, orbit; 0 ms: at once) within the limits of a move by hand. */
  glide(to: CameraPose, durationMs: number): void;
  /** Where the camera is going: the end of the current move, or where it is. */
  goal(): CameraPose;
  /** On the stairs between two levels the view is solid, as in the room at their foot; `outside` leaves it open there, to look at a floor from above. */
  cut(to: CameraPose, outside?: boolean): void;
  cancel(): void;
  step(now: number): void;
}

const scratch = new Vector3();

const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;
const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export function lerpPose(a: CameraPose, b: CameraPose, t: number): CameraPose {
  return { eye: lerp3(a.eye, b.eye, t), target: lerp3(a.target, b.target, t) };
}

/** `onStreet`: whether a street view may begin where the camera comes to the pavement. Over a cut-free floor the pavement is not there. */
export function createCameraDriver(camera: Camera, controls: RigControls, onStreet: () => boolean = () => true): CameraDriver {
  let flight: {
    path(t: number): CameraPose;
    durationMs: number;
    startedAt: number | null;
    /** Leaves the cutaway to where the eye is. */
    solid: boolean;
    to: CameraPose;
  } | null = null;

  /** The pavement of the street view the camera is in. */
  let street: Rect | null = null;
  /** Its last pose, and when a zoom-out was last stopped at its edge. */
  const held = { eye: new Vector3(), target: new Vector3() };
  let stoppedAt: number | null = null;
  let room: Room | null = null;
  /** Time of the last step. */
  let clock = 0;

  const pose = (): CameraPose => ({ eye: camera.position.toArray(), target: controls.target.toArray() });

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

  /** After every move: the room, and begins, keeps or ends the street view. */
  function track(): void {
    room = roomOf(camera.position) ?? (shaftOf(camera.position) && room);
    const near = camera.position.distanceTo(controls.target) <= STREET_MAX_M;
    street = near && (!flight || flight.solid) ? (street ?? (onStreet() ? streetAt(pose()) : null)) : null;
    if (!street) stoppedAt = null;
    held.eye.copy(camera.position);
    held.target.copy(controls.target);
  }

  /** Limits a move by hand in a street view. The first zoom-out stops at the edge, the next one goes on and so ends the view. */
  function holdOnStreet(area: Rect): void {
    const { target } = controls;
    const distance = camera.position.distanceTo(target);
    if (distance > STREET_MAX_M) {
      if (stoppedAt !== null && clock - stoppedAt > ZOOM_REST_MS) return;
      stoppedAt = clock;
      camera.position.copy(held.eye).sub(held.target).setLength(STREET_MAX_M - EPSILON).add(held.target);
      target.copy(held.target);
    } else if (distance < STREET_MAX_M * 0.9) stoppedAt = null;
    scratch.set(...streetShift(area, pose()));
    camera.position.add(scratch);
    target.add(scratch);
  }

  const goal = (): CameraPose => flight?.to ?? pose();

  function cut(to: CameraPose, outside = false): void {
    flight = null;
    street = null;
    dropMomentum();
    write(to);
    room = outside ? null : shaftOf(camera.position);
    track();
  }

  return {
    get flying() {
      return flight !== null;
    },
    get cutaway() {
      return (flight !== null && !flight.solid) || (!street && !room);
    },
    get street() {
      return street !== null;
    },
    get room() {
      return room;
    },
    flyTo(to, durationMs) {
      // Choosing the preset the camera is on is no flight, so the cutaway does not open for it.
      if (isAt(to)) {
        cut(to, true);
        return;
      }
      const from = pose();
      dropMomentum();
      write(from);
      flight = { path: flightPath(from, to), durationMs, startedAt: null, solid: street !== null && streetAt(to) === street, to };
    },
    glide(to, durationMs) {
      const from = pose();
      const last = goal();
      dropMomentum();
      write(to);
      if (street) {
        held.eye.set(...last.eye);
        held.target.set(...last.target);
        holdOnStreet(street);
      }
      const end = pose();
      flight = null;
      if (durationMs > 0) {
        write(from);
        flight = { path: (t) => lerpPose(from, end, easeOutCubic(t)), durationMs, startedAt: null, solid: true, to: end };
      }
      track();
    },
    goal,
    cut,
    cancel() {
      flight = null;
    },
    step(now) {
      clock = now;
      if (flight) {
        flight.startedAt ??= now;
        const t = Math.min(1, (now - flight.startedAt) / flight.durationMs);
        write(flight.path(t));
        if (t === 1) flight = null;
      } else if (street) holdOnStreet(street);
      track();
      // Orbit updates move the camera too; the popup tracker projects before the renderer refreshes matrices.
      camera.updateMatrixWorld();
    },
  };
}
