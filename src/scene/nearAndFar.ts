import { useFrame, useThree, type RootState } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { Box3, MathUtils, Vector2, type Mesh, type Object3D, type Vector3 } from 'three';
import { programsReady, startPrograms } from './warmUp';

/** What is in this layer alone throws a shadow and is not drawn: only the lights look at it (Lighting.tsx). */
export const SHADOW_LAYER = 12;

/**
 * As near (m) the model for close by is drawn, in a picture of MEASURED: farther off its fine lines flicker much more than the model for afar when somebody
 * turns, and a change shows less (docs/notes.md).
 */
export const NEAR_M = { door: 4, gate: 5, tvm: 6, lift: 10, car: 12 } as const;
export type NearKind = keyof typeof NEAR_M;
/** Never from farther off, however fine the picture is. */
export const MOST_M = 25;
/** So much farther off it goes than it came, so that nothing changes to and fro for somebody who stands there. */
const PLAY = 1.15;
/** Pixels from top to bottom, and the angle of the view. */
const MEASURED = { high: 900, fov: 50 };

const size = new Vector2();

/** How many times as large as in a picture of MEASURED a thing is in this one, as far off: a finer picture shows fine lines from farther off. */
export function fineness({ camera, gl }: Pick<RootState, 'camera' | 'gl'>): number {
  return (camera.projectionMatrix.elements[5]! * Math.tan(MathUtils.degToRad(MEASURED.fov / 2)) * gl.getDrawingBufferSize(size).y) / MEASURED.high;
}

/** Whether the model for close by is drawn so far away; `now`: it is at the moment. */
export function isNear(kind: NearKind, metres: number, now: boolean, fine: number): boolean {
  return metres < Math.min(NEAR_M[kind] * fine * (now ? PLAY : 1), MOST_M);
}

/** One thing in one place, drawn with one of two models. */
export interface Pair {
  far: Object3D;
  near: Object3D;
  /** From the camera to the thing. */
  metres(eye: Vector3): number;
}

/** One that never moves. */
export function standing(far: Object3D, near: Object3D): Pair {
  const box = new Box3().setFromObject(far);
  return { far, near, metres: (eye) => box.distanceToPoint(eye) };
}

/** The shadow is that of the model for afar at any distance: so a change has no map of the sun drawn again. */
function draw({ far, near }: Pair, close: boolean): void {
  near.visible = close;
  far.traverse((o) => {
    if ((o as Mesh).isMesh) o.layers.set(close ? SHADOW_LAYER : 0);
  });
}

const NOTHING: readonly Pair[] = [];

/** After what moves, and before the outline, which draws on the layers of what it goes round. */
export const NEAR_PRIORITY = -0.1;

/** Whether the shader programs of the models for close by are there. They come after the first picture: drawn before that, they would hold up a frame. */
export function usePrograms(things: readonly Pick<Pair, 'near'>[]): RefObject<boolean> {
  const get = useThree((s) => s.get);
  const ready = useRef(false);
  useEffect(() => {
    let live = true;
    const { gl, camera, scene } = get();
    for (const { near } of things) startPrograms(gl, near, camera, scene);
    void programsReady(gl).then(() => {
      if (live) ready.current = true;
    });
    return () => {
      live = false;
      ready.current = false;
    };
  }, [things, get]);
  return ready;
}

/** Draws each pair with the model for its distance. `programs`: of all that share them, when somebody else has asked for them. */
export function useNearAndFar(kind: NearKind, pairs: readonly Pair[], programs?: RefObject<boolean>): void {
  const own = usePrograms(programs ? NOTHING : pairs);
  const ready = programs ?? own;
  useLayoutEffect(() => {
    for (const pair of pairs) draw(pair, false);
    return () => pairs.forEach((pair) => draw(pair, false));
  }, [pairs]);
  useFrame((state) => {
    if (!ready.current || pairs.length === 0) return;
    const fine = fineness(state);
    for (const pair of pairs) {
      const now = pair.near.visible;
      const close = isNear(kind, pair.metres(state.camera.position), now, fine);
      if (close !== now) draw(pair, close);
    }
  }, NEAR_PRIORITY);
}
