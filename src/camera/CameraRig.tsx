import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useRef, type ComponentRef, type RefObject } from 'react';
import type { PerspectiveCamera } from 'three';
import { trackPointerTravel } from '../scene/clickGuard';
import { setCutawayActive } from '../scene/cutaway';
import { useReducedMotion } from '../scene/useReducedMotion';
import { createCameraDriver, type CameraDriver } from './driver';
import { fovFor } from './fov';
import { FLY_IN_START, PRESETS, type CameraPose, type PresetId } from './presets';

/** DESIGN "Reduced motion rule": presets and fly-in cut with this crossfade. */
const CROSSFADE_MS = 200;
/** After OrbitControls' own update (-1), before the scene's readers such as the popup tracker (0). */
const CAMERA_PRIORITY = -0.5;
/** After the effect composer (1): the drawing buffer is readable only in the task that rendered it. */
const AFTER_RENDER_PRIORITY = 2;

/** A new object per click, so choosing the selected preset again flies back to it. */
export interface CameraRequest {
  id: PresetId;
  durationMs: number;
}

function fadeOutFrame(source: HTMLCanvasElement, overlay: HTMLCanvasElement): void {
  const context = overlay.getContext('2d');
  if (!context) return;
  for (const a of overlay.getAnimations()) a.cancel();
  overlay.width = source.width;
  overlay.height = source.height;
  context.drawImage(source, 0, 0);
  const fade = overlay.animate([{ opacity: 1 }, { opacity: 0 }], { duration: CROSSFADE_MS });
  fade.onfinish = () => {
    overlay.width = 0;
    overlay.height = 0;
  };
}

/** Orbit camera, fly-in once `started`, a flight per request and the shell mode that goes with the view (VIEW-11). */
export function CameraRig({
  started,
  request,
  overlay,
}: {
  started: boolean;
  request: CameraRequest;
  overlay: RefObject<HTMLCanvasElement | null>;
}) {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const get = useThree((s) => s.get);
  const { width, height } = useThree((s) => s.size);
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const driver = useRef<CameraDriver>(null);
  const destination = useRef<CameraPose>(null);
  const pendingCut = useRef<CameraPose>(null);
  const reduced = useReducedMotion();

  useLayoutEffect(() => {
    if (!controls.current) return;
    driver.current = createCameraDriver(camera, controls.current);
    driver.current.cut(FLY_IN_START);
  }, [camera]);

  useEffect(() => trackPointerTravel(gl.domElement), [gl]);

  useLayoutEffect(() => {
    const lens = get().camera as PerspectiveCamera;
    lens.fov = fovFor(width, height);
    lens.updateProjectionMatrix();
  }, [get, camera, width, height]);

  useEffect(() => {
    if (!started || !driver.current) return;
    const pose = PRESETS[request.id];
    destination.current = pose;
    pendingCut.current = null;
    if (reduced.current) {
      driver.current.cancel();
      pendingCut.current = pose;
    } else {
      driver.current.flyTo(pose, request.durationMs);
    }
  }, [started, request, reduced]);

  useFrame(() => {
    const d = driver.current;
    if (!d) return;
    if (d.flying && reduced.current) {
      d.cancel();
      pendingCut.current = destination.current;
    }
    d.step(performance.now());
    // Here, not where a cut happens: the crossfade copies the old pose in the old mode.
    setCutawayActive(d.cutaway);
  }, CAMERA_PRIORITY);

  useFrame(() => {
    const pose = pendingCut.current;
    if (!pose) return;
    pendingCut.current = null;
    if (overlay.current) fadeOutFrame(gl.domElement, overlay.current);
    driver.current?.cut(pose);
  }, AFTER_RENDER_PRIORITY);

  return (
    <OrbitControls
      ref={controls}
      enableDamping
      onStart={() => {
        driver.current?.cancel();
        pendingCut.current = null;
      }}
    />
  );
}
