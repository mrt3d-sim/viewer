import { act, cleanup, render } from '@testing-library/react';
import { Group, Mesh, MeshBasicMaterial, BoxGeometry, PerspectiveCamera } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import type { SceneState } from './scene/StationCanvas';

const r3f = vi.hoisted(() => ({
  frames: new Map<() => void, number>(),
  state: {} as Record<string, unknown>,
}));

vi.mock('@react-three/fiber', async () => {
  const { useEffect } = await import('react');
  return {
    useThree: (select: (s: unknown) => unknown) => select(r3f.state),
    useFrame: (fn: () => void, priority = 0) =>
      useEffect(() => {
        r3f.frames.set(fn, priority);
        return () => {
          r3f.frames.delete(fn);
        };
      }),
  };
});
vi.mock('./scene/StationCanvas', async () => {
  const { useEffect } = await import('react');
  return {
    StationCanvas: ({ children, onReady }: { children: ReactNode; onReady(scene: SceneState): void }) => {
      useEffect(() => onReady({ mode: 'placeholder', whole: true, lateFailed: false, crowd: null, vehicles: null }), [onReady]);
      return <>{children}</>;
    },
  };
});
vi.mock('./camera/CameraRig', () => ({ CameraRig: () => null }));
vi.mock('./selection/Popups', () => ({ PopupLayer: () => null, PopupTracker: () => null }));
vi.mock('./scene/SelectionOutline', () => ({ SelectionOutline: () => null }));
vi.mock('./splash/LoadingScreen', () => ({ LoadingScreen: () => null }));
vi.mock('./source/useDataSource', () => ({ useDataSource: () => ({}) }));
vi.mock('./assets/stationFiles', () => ({ createStationFiles: () => ({}) }));

/** The whole app at `search`, so that the flag gate itself is under test. */
async function renderApp(search: string) {
  vi.resetModules();
  window.history.replaceState(null, '', `/${search}`);
  const { App } = await import('./App');
  const picking = await import('./scene/picking');
  await act(async () => {
    render(<App />);
  });
  return picking;
}

const hooks = () => (window as unknown as { __viewer?: import('./testHooks').ViewerTestHooks }).__viewer;
/** One frame in priority order, as R3F runs it: `scene` stands in for the components that place objects at 0. */
const frame = (scene = () => {}) => {
  scene();
  for (const [fn] of [...r3f.frames].sort((a, b) => a[1] - b[1])) fn();
};

beforeEach(() => {
  const camera = new PerspectiveCamera(90, 2, 0.1, 100);
  camera.position.set(0, 0, 10);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const canvas = document.createElement('canvas');
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 400 }) as DOMRect;
  r3f.state = { camera, gl: { domElement: canvas } };
});

afterEach(() => {
  cleanup();
  r3f.frames.clear();
  window.history.replaceState(null, '', '/');
});

describe('window.__viewer', () => {
  it.each(['', '?testHooks=0', '?mockRate=10'])('is absent without the flag (%j)', async (search) => {
    await renderApp(search);
    expect('__viewer' in window).toBe(false);
  });

  it('exists with ?testHooks=1 and goes away on unmount', async () => {
    await renderApp('?testHooks=1');
    expect(hooks()?.ready).toBe(true);
    expect(hooks()?.assetsMode).toBe('placeholder');
    expect(hooks()?.simTime()).toBeNull();
    cleanup();
    expect('__viewer' in window).toBe(false);
  });

  it('is read-only', async () => {
    await renderApp('?testHooks=1');
    const h = hooks()!;
    expect(Object.isFrozen(h)).toBe(true);
    expect(() => Object.assign(window, { __viewer: {} })).toThrow(TypeError);
    expect(Object.keys(h).sort()).toEqual(
      ['assetsMode', 'camera', 'casts', 'doorLeaves', 'figures', 'look', 'pictureDpr', 'project', 'psdSlides', 'ready', 'screenGlass', 'simTime', 'startFrameLog', 'preset', 'stepPhase', 'stopFrameLog', 'streetShown', 'streets', 'sun', 'suns', 'themeMix', 'trainX', 'viewOffset'].sort(),
    );
  });

  it('projects a pick point in CSS pixels, or null when it is not on screen', async () => {
    const { registerPick } = await renderApp('?testHooks=1');
    const root = new Group();
    const box = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ visible: false }));
    box.userData = { pick: true };
    root.add(box);
    const target = { kind: 'facility', id: 'ESC-P2' } as const;
    const off = registerPick(target, root);
    const project = () => hooks()!.project(target);

    box.position.set(0, 0, 0);
    expect(project()).toEqual({ x: 400, y: 200 });
    box.position.set(5, 0, 0);
    expect(project()?.x).toBeCloseTo(500);
    box.position.set(40, 0, 0);
    expect(project(), 'beside the frustum').toBeNull();
    box.position.set(0, 0, 20);
    expect(project(), 'behind the camera').toBeNull();
    box.position.set(0, 0, 0);
    root.visible = false;
    expect(project(), 'hidden').toBeNull();
    off();
    expect(project(), 'not registered').toBeNull();
  });

  it('logs the world x of the placed consist group once per frame', async () => {
    const { registerPick } = await renderApp('?testHooks=1');
    const h = hooks()!;
    h.startFrameLog('TS-11');
    frame(); // not in the scene yet
    const parent = new Group();
    parent.position.x = 1;
    const root = new Group();
    const consist = new Group();
    consist.name = 'consist-TS-11';
    parent.add(root);
    root.add(consist);
    const off = registerPick({ kind: 'train', id: 'TS-11' }, root);
    expect(h.trainX('TS-11'), 'not rendered yet').toBeNull();
    for (const x of [-4, -3.5, -3.25]) frame(() => consist.position.setX(x));
    expect(h.trainX('TS-11')).toBe(-2.25);
    expect(h.stopFrameLog()).toEqual([-3, -2.5, -2.25]);
    h.startFrameLog('TS-11');
    expect(h.stopFrameLog()).toEqual([]);
    off();
    frame();
    expect(h.trainX('TS-11'), 'left the scene').toBeNull();
  });

  it('counts the doors and the glass of the model of a car that is drawn, not of the other one', async () => {
    const { registerPick } = await renderApp('?testHooks=1');
    const { SHADOW_LAYER } = await import('./scene/nearAndFar');
    const car = (x: number) => {
      const panel = new Mesh(new BoxGeometry(), new MeshBasicMaterial({ name: 'interior.screen_glass' }));
      const leaf = Object.assign(new Group(), { name: 'ratangga-middle-door-left-1a' }).add(panel);
      leaf.position.x = x;
      return new Group().add(leaf);
    };
    const [far, near] = [car(0.5), car(0.6)];
    const off = registerPick({ kind: 'train', id: 'TS-11' }, new Group().add(Object.assign(new Group(), { name: 'consist-TS-11' }).add(far, near)));
    const seen = () => [hooks()!.doorLeaves('TS-11').map(({ slide }) => slide), hooks()!.screenGlass('TS-11').length];
    near.visible = false;
    expect(seen()).toEqual([[0.5], 1]);
    near.visible = true;
    far.traverse((o) => o.layers.set(SHADOW_LAYER));
    expect(seen()).toEqual([[0.6], 1]);
    off();
  });

  it('reads after placement and rendering', async () => {
    await renderApp('?testHooks=1');
    expect(Math.max(...r3f.frames.values())).toBeGreaterThan(2);
  });
});
