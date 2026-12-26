import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree, type Size } from '@react-three/fiber';
import { useCallback, useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { MOUSE, TOUCH, Vector3 } from 'three';
import type { PerspectiveCamera } from 'three';
import { trackPointerTravel } from '../scene/clickGuard';
import { setOutdoors, setShellView } from '../scene/cutaway';
import { floorToOpen, getFloor, setFloor, storeFloor, type Floor } from '../scene/floors';
import { STREET_Y } from '../scene/layout';
import { useReducedMotion } from '../scene/useReducedMotion';
import { createCameraDriver, type CameraDriver } from './driver';
import { STREET_EYE_Y } from './flight';
import { amongWalls, floorAt, overStation, viewAt, type FloorView } from './floorView';
import { fovFor } from './fov';
import { NUDGE_MS, ORBIT_MS, panPose, raisePose, rotatePose, ROTATE_STEP, turnPose, ZOOM_STEP, zoomPose, type CameraCommand } from './nudge';
import type { CameraPose, PresetId } from './presets';

/** DESIGN "Reduced motion rule": presets and fly-in cut with this crossfade. */
const CROSSFADE_MS = 200;
/** From a room of the station to the streets over it (owner, 26 December 2026). */
const MELT_MS = 800;
/** After OrbitControls' own update (-1), before the scene's readers such as the popup tracker (0). */
const CAMERA_PRIORITY = -0.5;
/** After the effect composer (1): the drawing buffer is readable only in the task that rendered it. */
const AFTER_RENDER_PRIORITY = 2;

/** A new object per click, so choosing the selected preset again flies back to it. `id` null = a framed object. */
export interface CameraRequest {
  pose: CameraPose;
  id: PresetId | null;
  /** The floor to show from there, when it is not the one the view is on. */
  floor?: Floor | undefined;
  durationMs: number;
}

/** What the rig hands its parent: toolbar and keyboard commands, and the pose it is heading for. */
export interface CameraHandle {
  run(c: CameraCommand): void;
  /** Puts the camera there at once: the views drawn under the loading screen. */
  cut(pose: CameraPose, floor: Floor): void;
  pose(): CameraPose | null;
  /** Lends the camera: until it is given back only `frame` moves it, once a frame. Null before there is one. */
  lend(frame: (lens: PerspectiveCamera, size: Size) => void): Loan | null;
}

export interface Loan {
  /** The view that it goes back to, and whether it has the streets in the picture. */
  home: CameraPose;
  outside: boolean;
  /** Pixels that its picture is shifted there, beside the panel or above the sheet: those may change meanwhile. */
  offset(): { x: number; y: number };
  /** The next picture is the last of what is drawn now: it melts into the streets, or back into what was drawn before them. */
  streets(on: boolean): void;
  /** Gives it back, with view, floor and lens as they were. The last picture melts away in this time. */
  end(fadeMs: number): void;
}

/** Capture mode (decision 75): one deterministic orbit turn after the fly-in, then `<html data-capture="done">`. */
export const CAPTURE_MS = 24_000;

const TWO_PI = Math.PI * 2;

const STREETS: FloorView = { floor: 'street', shell: 'street', outdoors: true };

/** How far a move by hand has to go up: beside the station nothing lies under the streets, so there it stays over them. */
const lift = (world: boolean, eye: Vector3): number =>
  world && getFloor() === 'street' && !overStation(eye) ? Math.max(0, STREET_EYE_Y[0] - eye.y) : 0;

function fadeOutFrame(source: HTMLCanvasElement, overlay: HTMLCanvasElement, duration: number): void {
  const context = overlay.getContext('2d');
  if (!context) return;
  // What is left of a picture that is still melting away: the new one goes over it, so that the screen does not jump.
  let left = Number(getComputedStyle(overlay).opacity);
  for (const a of overlay.getAnimations()) a.cancel();
  if (left === 0 || overlay.width !== source.width || overlay.height !== source.height) {
    left = 0;
    overlay.width = source.width;
    overlay.height = source.height;
  }
  context.globalAlpha = 1 - left;
  context.drawImage(source, 0, 0);
  const fade = overlay.animate([{ opacity: 1 }, { opacity: 0 }], { duration });
  fade.onfinish = () => {
    overlay.width = 0;
    overlay.height = 0;
  };
}

/** Orbit camera, fly-in once `started`, a flight per request and the shell mode that goes with the view (VIEW-11). */
export function CameraRig({
  start,
  floor,
  started,
  request,
  overlay,
  commands,
  onOrbit,
  capture = false,
  world = false,
  offsetX = 0,
  offsetY = 0,
}: {
  /** Where it waits until `started`, and on which floor. */
  start: CameraPose;
  floor: Floor;
  started: boolean;
  request: CameraRequest;
  overlay: RefObject<HTMLCanvasElement | null>;
  /** Filled by the rig. */
  commands: RefObject<CameraHandle | null>;
  onOrbit(on: boolean): void;
  capture?: boolean;
  /** The streets round the station are there. */
  world?: boolean;
  /** Pixels to shift the projection centre left, so the scene centres in the space beside the docked panel. */
  offsetX?: number;
  /** Pixels to shift it up, so the scene centres above the mobile bottom sheet. */
  offsetY?: number;
}) {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const get = useThree((s) => s.get);
  const { width, height } = useThree((s) => s.size);
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const driver = useRef<CameraDriver>(null);
  const destination = useRef<CameraRequest>(null);
  /** What happens once the next picture is there, which then melts away. */
  const pending = useRef<{ ms: number; then(): void }>(null);
  /** In a street view on the last frame, and the floor it goes back to when a move by hand ends it. */
  const street = useRef<{ was: boolean; back: Floor }>({ was: false, back: 'all' });
  const reduced = useReducedMotion();
  /** Cinematic orbit: the pose it started from, when, and how long one turn takes. */
  const orbit = useRef<{ from: CameraPose; at: number | null; turnMs: number; once: boolean } | null>(null);
  /** The fly-in has landed (capture starts its orbit there). */
  const flown = useRef({ was: false, landed: false });
  const borrower = useRef<Parameters<CameraHandle['lend']>[0]>(null);
  const onOrbitRef = useRef(onOrbit);
  useEffect(() => {
    onOrbitRef.current = onOrbit;
  });

  const stopOrbit = useCallback(() => {
    if (!orbit.current) return;
    orbit.current = null;
    onOrbitRef.current(false);
  }, []);

  const showFloor = useCallback((floor: Floor) => {
    setFloor(floor);
    street.current.was = false;
  }, []);

  const cutTo = useCallback(
    (to: CameraRequest) => {
      pending.current = {
        ms: CROSSFADE_MS,
        then() {
          showFloor(to.floor ?? floorAt(to.pose, to.id));
          driver.current?.cut(to.pose, to.floor !== undefined);
        },
      };
    },
    [showFloor],
  );

  /** The view offset currently applied, eased toward the goal per frame (a lens change, not a camera move). */
  const shift = useRef({ x: 0, y: 0 });
  const shiftGoal = useRef({ x: offsetX, y: offsetY });
  useEffect(() => {
    shiftGoal.current = { x: offsetX, y: offsetY };
  }, [offsetX, offsetY]);
  const applyShift = useCallback(
    (lens: PerspectiveCamera, px: { x: number; y: number }) => {
      const { width, height } = get().size;
      shift.current = px;
      if (Math.abs(px.x) < 0.5 && Math.abs(px.y) < 0.5) lens.clearViewOffset();
      else lens.setViewOffset(width, height, px.x, px.y, width, height);
    },
    [get],
  );
  const setLens = useCallback(() => {
    const { camera: lens, size } = get() as { camera: PerspectiveCamera; size: Size };
    lens.fov = fovFor(size.width, size.height);
    applyShift(lens, shift.current);
    lens.updateProjectionMatrix();
  }, [get, applyShift]);
  useLayoutEffect(setLens, [setLens, camera, width, height]);

  useImperativeHandle(
    commands,
    () => ({
      pose: () => driver.current?.goal() ?? null,
      cut: (pose: CameraPose, floor: Floor) => {
        showFloor(floor);
        driver.current?.cut(pose);
      },
      lend: (frame) => {
        const d = driver.current;
        const hand = controls.current;
        if (!d || !hand) return null;
        stopOrbit();
        // What was to come after the last picture comes now.
        pending.current?.then();
        pending.current = null;
        const [eye, turn] = [camera.position.clone(), camera.quaternion.clone()];
        const [home, fromAbove] = [d.goal(), d.room === null];
        // In the middle of a flight, what is to be seen at its end is not what is drawn now.
        d.cut(home, fromAbove);
        const there = viewAt(getFloor(), camera.position, d);
        camera.position.copy(eye);
        camera.quaternion.copy(turn);
        borrower.current = frame;
        hand.enabled = false;
        return {
          home,
          outside: there.outdoors && home.eye[1] > STREET_Y,
          offset: () => shiftGoal.current,
          streets: (on) => {
            pending.current = {
              ms: MELT_MS,
              then() {
                const { floor, shell, outdoors } = on ? STREETS : there;
                setFloor(floor);
                setShellView(shell);
                setOutdoors(outdoors);
              },
            };
          },
          end: (ms) => {
            // Nobody moves it in the picture that melts away.
            borrower.current = () => undefined;
            pending.current = {
              ms,
              then() {
                borrower.current = null;
                hand.enabled = true;
                shift.current = shiftGoal.current;
                setLens();
                showFloor(there.floor);
                d.cut(home, fromAbove);
              },
            };
          },
        };
      },
      run: (c: CameraCommand) => {
      const d = driver.current;
      if (!d || borrower.current) return;
      if (c.type === 'orbit') {
        if (!c.on || reduced.current) return stopOrbit();
        d.cancel();
        orbit.current = { from: d.goal(), at: null, turnMs: ORBIT_MS, once: false };
        onOrbitRef.current(true);
        return;
      }
      stopOrbit();
      const goal = d.goal();
      const next =
        c.type === 'zoom'
          ? zoomPose(goal, c.dir > 0 ? ZOOM_STEP : 1 / ZOOM_STEP)
          : c.type === 'rotate'
            ? (amongWalls(getFloor(), new Vector3(...goal.eye), d.street) ? turnPose : rotatePose)(goal, c.dir * ROTATE_STEP)
            : panPose(goal, c.x, c.z);
      pending.current = null;
      d.glide(raisePose(next, lift(world, new Vector3(...next.eye))), reduced.current ? 0 : NUDGE_MS);
      },
    }),
    [camera, reduced, stopOrbit, showFloor, setLens, world],
  );

  useLayoutEffect(() => {
    if (!controls.current) return;
    driver.current = createCameraDriver(camera, controls.current, () => ['street', 'all'].includes(getFloor()));
    setFloor(floor);
    driver.current.cut(start);
  }, [camera, start, floor]);

  useEffect(() => trackPointerTravel(gl.domElement), [gl]);

  useFrame((_, dt) => {
    const goal = shiftGoal.current;
    const cur = shift.current;
    if (cur === goal || borrower.current) return;
    const lens = get().camera as PerspectiveCamera;
    const k = reduced.current ? 1 : 1 - Math.exp(-dt * 12);
    const near = Math.abs(goal.x - cur.x) < 0.5 && Math.abs(goal.y - cur.y) < 0.5;
    applyShift(lens, near ? goal : { x: cur.x + (goal.x - cur.x) * k, y: cur.y + (goal.y - cur.y) * k });
    lens.updateProjectionMatrix();
  });

  useEffect(() => {
    if (!started || !driver.current) return;
    stopOrbit();
    destination.current = request;
    if (!borrower.current) pending.current = null;
    if (reduced.current) {
      driver.current.cancel();
      cutTo(request);
    } else {
      showFloor(request.floor ?? floorAt(request.pose, request.id));
      driver.current.flyTo(request.pose, request.durationMs);
    }
  }, [started, request, reduced, stopOrbit, showFloor, cutTo]);

  // The text view comes instead. Before the start it names the floor asked for, not the one the camera waits on under the loading screen; later the one in view,
  // however that was reached, and "Tampilkan 3D" opens it again.
  const [first] = useState(request);
  const leave = useEffectEvent(() => {
    // No picture comes any more: a borrower that goes with it gives the floor back here.
    pending.current?.then();
    if (!started) setFloor(request === first ? floorToOpen() : (request.floor ?? floorAt(request.pose, request.id)));
    if (getFloor() !== floorToOpen()) storeFloor(getFloor());
  });
  useEffect(() => leave, []);

  useFrame(() => {
    const d = driver.current;
    if (!d) return;
    if (borrower.current) return borrower.current(get().camera as PerspectiveCamera, get().size);
    if (d.flying && reduced.current) {
      d.cancel();
      cutTo(destination.current!);
    }
    const now = performance.now();
    const o = orbit.current;
    if (o && !d.flying) {
      o.at ??= now;
      const turn = Math.min(1, (now - o.at) / o.turnMs);
      d.glide(rotatePose(o.from, (o.once ? turn : (now - o.at) / o.turnMs) * TWO_PI), 0);
      if (o.once && turn === 1) {
        stopOrbit();
        document.documentElement.dataset['capture'] = 'done';
      }
    }
    if (flown.current.was && !d.flying) flown.current.landed = true;
    flown.current.was = d.flying;
    if (capture && flown.current.landed && !orbit.current && document.documentElement.dataset['capture'] === undefined) {
      document.documentElement.dataset['capture'] = 'orbit';
      orbit.current = { from: d.goal(), at: null, turnMs: CAPTURE_MS, once: true };
    }
    const eye = get().camera.position;
    const up = lift(world, eye);
    if (up > 0) {
      eye.y += up;
      controls.current!.target.y += up;
    }
    d.step(now);
    // Here, not where a cut happens: the crossfade copies the old pose in the old mode.
    const s = street.current;
    if (s.was && !d.street) setFloor(s.back);
    s.was = d.street;
    const view = viewAt(getFloor(), camera.position, d);
    setFloor(view.floor);
    if (!d.street && !d.flying) s.back = view.floor === 'street' ? 'street' : 'all';
    setShellView(view.shell);
    setOutdoors(view.outdoors);
  }, CAMERA_PRIORITY);

  useFrame(() => {
    const next = pending.current;
    if (!next) return;
    pending.current = null;
    if (next.ms > 0 && overlay.current) fadeOutFrame(gl.domElement, overlay.current, next.ms);
    next.then();
  }, AFTER_RENDER_PRIORITY);

  return (
    <OrbitControls
      ref={controls}
      enableDamping
      zoomToCursor
      // Decision 130: left-drag pans, right-drag rotates; touch unchanged.
      mouseButtons={{ LEFT: MOUSE.PAN, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.ROTATE }}
      touches={{ ONE: TOUCH.ROTATE, TWO: TOUCH.DOLLY_PAN }}
      onStart={() => {
        driver.current?.cancel();
        pending.current = null;
        stopOrbit();
      }}
    />
  );
}
