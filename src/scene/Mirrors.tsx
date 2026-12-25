import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { CubeCamera, HalfFloatType, WebGLCubeRenderTarget, type Material, type MeshStandardMaterial, type Object3D } from 'three';
import { cutawayActive, drawnOn, drawUnderStreet } from './cutaway';
import { PARTITIONS } from './layout';

/**
 * In the middle of the first partition (layout PARTITIONS), at eye height: with the partitions hidden the camera sees both
 * platform halves.
 */
const EYE: [number, number, number] = [PARTITIONS[0] ? (PARTITIONS[0].x[0] + PARTITIONS[0].x[1]) / 2 : 0, 1.6, 0];
const SIZE_PX = 256;
/** Moving or transient parts a frozen capture must not keep; the crowd figures stand still, so they stay. */
const DYNAMIC = ['trains', 'outage-markers'];
/** After the cutaway hook (0) has put the shell in the frame's mode, before the composer (1). */
const CAPTURE_PRIORITY = 0.5;

export interface MirrorCapture {
  /** Renders the cube with trains and markers hidden. */
  capture(scene: Object3D, render: () => void): void;
  dispose(): void;
}

/**
 * The capture fills `target` and points every material under `mirrors` at it. It hides `walls` (the
 * double-sided partition's node) and the mirrors, so the camera inside the partition sees out of it; beyond the
 * track the interior clear colour stands in for the hidden box walls. Hiding compiles nothing, unlike a side change.
 */
export function mirrorCapture(mirrors: Object3D, target: WebGLCubeRenderTarget, walls: Object3D | null = null): MirrorCapture {
  const materials = new Set<MeshStandardMaterial>();
  mirrors.traverse((o) => {
    const m = (o as { material?: Material | Material[] }).material;
    for (const mat of [m ?? []].flat()) if ((mat as MeshStandardMaterial).isMeshStandardMaterial) materials.add(mat as MeshStandardMaterial);
  });
  const before = new Map([...materials].map((m) => [m, m.envMap]));
  return {
    capture(scene, render) {
      const named = DYNAMIC.flatMap((name) => scene.getObjectsByProperty('name', name));
      const hidden = [...named, mirrors, ...(walls ? [walls] : [])].filter((o) => o.visible);
      for (const o of hidden) o.visible = false;
      try {
        render();
      } finally {
        for (const o of hidden) o.visible = true;
      }
      target.texture.needsPMREMUpdate = true;
      for (const m of materials) {
        m.envMap = target.texture;
        m.needsUpdate = true;
      }
    },
    dispose() {
      for (const [m, env] of before) {
        m.envMap = env;
        m.needsUpdate = true;
      }
    },
  };
}

/**
 * SHELL-mirrors reflect the platform (assets handoff 2026-12-16): one cube capture on the first frame drawn solid
 * (the cutaway would capture ghosts) with the `whole` station there, never again (NFR-01). The street hides the
 * platform, so from there it asks for it first and takes the next frame. Until then they show the scene's environment.
 */
export function Mirrors({ shell, whole }: { shell: Object3D; whole: boolean }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const parts = useRef<{ camera: CubeCamera; capture: MirrorCapture; done: boolean } | null>(null);

  useEffect(() => {
    const mirrors = shell.getObjectByName('SHELL-mirrors');
    if (!mirrors) return;
    const target = new WebGLCubeRenderTarget(SIZE_PX, { type: HalfFloatType });
    const camera = new CubeCamera(0.1, 200, target);
    camera.position.set(...EYE);
    camera.updateMatrixWorld(true);
    const capture = mirrorCapture(mirrors, target, shell.getObjectByName('SHELL-platform-walls') ?? null);
    parts.current = { camera, capture, done: false };
    return () => {
      parts.current = null;
      drawUnderStreet(false);
      capture.dispose();
      target.dispose();
    };
  }, [shell]);

  useFrame(() => {
    const p = parts.current;
    if (!p || p.done || !whole || cutawayActive()) return;
    // From the street the platform is not drawn: it is there in the next frame.
    if (!drawnOn(['platform'])) return drawUnderStreet(true);
    p.capture.capture(scene, () => {
      // The composer turns autoClear off; uncleared, the cube's fresh depth buffer (0) would reject every fragment.
      const autoClear = gl.autoClear;
      gl.autoClear = true;
      try {
        p.camera.update(gl, scene);
      } finally {
        gl.autoClear = autoClear;
      }
    });
    p.done = true;
    drawUnderStreet(false);
  }, CAPTURE_PRIORITY);

  return null;
}
