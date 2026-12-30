import { createRoot, events, extend, type DomEvent, type RootState } from '@react-three/fiber';
import { act } from '@testing-library/react';
import type { ReactNode } from 'react';
import * as THREE from 'three';
import type { Vec3 } from './layout';

const SIZE = { width: 1280, height: 800, top: 0, left: 0 };

export interface TestRoot {
  readonly state: RootState;
  /** The same scene with other properties. */
  render(children: ReactNode): void;
  /** A pointer move at a world point, through R3F's own event handling. */
  pointAt(world: Vec3): void;
  unmount(): void;
}

/** Test helper: R3F's reconciler and events with the camera at `eye`, without WebGL. */
export async function mountScene(children: ReactNode, eye: Vec3, target: Vec3): Promise<TestRoot> {
  extend(THREE as unknown as Parameters<typeof extend>[0]);
  const canvas = document.createElement('canvas');
  const root = createRoot(canvas);
  const gl = {
    render() {},
    compile() {},
    setSize() {},
    setPixelRatio() {},
    getRenderTarget: () => null,
    setRenderTarget() {},
    getDrawingBufferSize: (size: THREE.Vector2) => size.set(SIZE.width, SIZE.height),
    info: { programs: [] },
    shadowMap: {},
    extensions: { has: () => true },
    domElement: canvas,
  };
  await root.configure({
    gl: gl as unknown as THREE.WebGLRenderer,
    events,
    frameloop: 'never',
    size: SIZE,
    dpr: 1,
    camera: { position: eye, fov: 50, near: 0.1, far: 2000 },
  });
  let store: ReturnType<typeof root.render> | undefined;
  act(() => {
    store = root.render(children);
  });
  const state = store!.getState();
  state.camera.lookAt(...target);
  state.camera.updateMatrixWorld();
  return {
    state,
    render(next) {
      act(() => void root.render(next));
    },
    pointAt(world) {
      state.scene.updateMatrixWorld(true);
      const v = new THREE.Vector3(...world).project(state.camera);
      const offsetX = ((v.x + 1) / 2) * SIZE.width;
      const offsetY = ((1 - v.y) / 2) * SIZE.height;
      const event = { type: 'pointermove', offsetX, offsetY, clientX: offsetX, clientY: offsetY };
      state.events.handlers!.onPointerMove(event as unknown as DomEvent as PointerEvent);
    },
    unmount() {
      act(() => root.unmount());
    },
  };
}
