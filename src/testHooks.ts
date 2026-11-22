import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { Vector3 } from 'three';
import type { AssetsMode } from './scene/StationCanvas';
import { pickRegistry } from './scene/picking';
import { projectPickPoint } from './scene/pickPoint';
import { targetKey, type SelectionTarget } from './selection/selection';
import { useStationStore } from './state/StoreProvider';

/** `window.__viewer`, present only with ?testHooks=1. It reads the app and cannot change it. */
export interface ViewerTestHooks {
  /** The station is in the scene; the loading screen may still be playing out. */
  readonly ready: boolean;
  /** Final once `ready`. */
  readonly assetsMode: AssetsMode;
  /** CSS-pixel screen position of the target's pick point, null if off-screen; it may be occluded. */
  project(target: SelectionTarget): { x: number; y: number } | null;
  /** World x of the train's consist group on the last rendered frame, null if it has none in the scene. */
  trainX(id: string): number | null;
  startFrameLog(id: string): void;
  /** That x on each rendered frame since startFrameLog. */
  stopFrameLog(): number[];
  simTime(): string | null;
}

declare global {
  interface Window {
    readonly __viewer?: ViewerTestHooks;
  }
}

/**
 * After Trains has placed the groups (0), the composer has rendered (1) and the camera rig has cut (2).
 * Rendering is already manual through those two, so this priority takes nothing over from R3F.
 */
const AFTER_RENDER_PRIORITY = 3;
const TRAIN_KEY = 'train:';
const world = new Vector3();

interface Props {
  ready: boolean;
  assetsMode: AssetsMode;
}

/** In-canvas, for the camera and the frame loop. App mounts it only when `config.testHooks`. */
export function TestHooks(props: Props) {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const store = useStationStore();
  const latest = useRef(props);
  const log = useRef<{ id: string; xs: number[] }>(null);
  const rendered = useRef(new Map<string, number>());

  useLayoutEffect(() => {
    latest.current = props;
  });

  useEffect(() => {
    const hooks: ViewerTestHooks = Object.freeze({
      get ready() {
        return latest.current.ready;
      },
      get assetsMode() {
        return latest.current.assetsMode;
      },
      project(target: SelectionTarget) {
        const root = pickRegistry.get(targetKey(target));
        if (!root) return null;
        const rect = gl.domElement.getBoundingClientRect();
        const p = projectPickPoint(root, camera, rect);
        if (!p || p.x < 0 || p.x > rect.width || p.y < 0 || p.y > rect.height) return null;
        return { x: p.x + rect.left, y: p.y + rect.top };
      },
      trainX: (id: string) => rendered.current.get(id) ?? null,
      startFrameLog(id: string) {
        log.current = { id, xs: [] };
      },
      stopFrameLog() {
        const xs = log.current?.xs ?? [];
        log.current = null;
        return xs;
      },
      simTime: () => store.getState().station?.snapshot.sim_time ?? null,
    });
    Object.defineProperty(window, '__viewer', { value: hooks, configurable: true });
    return () => {
      Reflect.deleteProperty(window, '__viewer');
    };
  }, [camera, gl, store]);

  useFrame(() => {
    const xs = rendered.current;
    xs.clear();
    for (const [key, root] of pickRegistry) {
      if (!key.startsWith(TRAIN_KEY)) continue;
      const id = key.slice(TRAIN_KEY.length);
      const group = root.getObjectByName(`consist-${id}`);
      if (group) xs.set(id, group.getWorldPosition(world).x);
    }
    const current = log.current;
    if (!current) return;
    const x = xs.get(current.id);
    if (x !== undefined) current.xs.push(x);
  }, AFTER_RENDER_PRIORITY);

  return null;
}
