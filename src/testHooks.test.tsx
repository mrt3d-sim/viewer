import { act, cleanup, render } from '@testing-library/react';
import { Group, Mesh, MeshBasicMaterial, BoxGeometry, PerspectiveCamera } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';

const r3f = vi.hoisted(() => ({
  frames: new Set<() => void>(),
  state: {} as Record<string, unknown>,
  trainX: new Map<string, number>(),
}));

vi.mock('@react-three/fiber', async () => {
  const { useEffect } = await import('react');
  return {
    useThree: (select: (s: unknown) => unknown) => select(r3f.state),
    useFrame: (fn: () => void) =>
      useEffect(() => {
        r3f.frames.add(fn);
        return () => {
          r3f.frames.delete(fn);
        };
      }),
  };
});
vi.mock('./scene/StationCanvas', async () => {
  const { useEffect } = await import('react');
  return {
    StationCanvas: ({ children, onReady }: { children: ReactNode; onReady(mode: string): void }) => {
      useEffect(() => onReady('placeholder'), [onReady]);
      return <>{children}</>;
    },
  };
});
vi.mock('./camera/CameraRig', () => ({ CameraRig: () => null }));
vi.mock('./selection/Popups', () => ({ PopupLayer: () => null, PopupTracker: () => null }));
vi.mock('./scene/SelectionOutline', () => ({ SelectionOutline: () => null }));
vi.mock('./splash/LoadingScreen', () => ({ LoadingScreen: () => null }));
vi.mock('./source/useDataSource', () => ({ useDataSource: () => {} }));
vi.mock('./assets/manifest', () => ({ loadManifest: () => Promise.resolve(null) }));
vi.mock('./trains/Trains', () => ({ displayedTrainX: (id: string) => r3f.trainX.get(id) ?? null }));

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
const frame = () => r3f.frames.forEach((fn) => fn());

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
  r3f.trainX.clear();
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
      ['assetsMode', 'project', 'ready', 'simTime', 'startFrameLog', 'stopFrameLog', 'trainX'].sort(),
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

  it('logs the displayed x once per frame until stopped', async () => {
    await renderApp('?testHooks=1');
    const h = hooks()!;
    frame();
    h.startFrameLog('TS-11');
    frame(); // not in the stream yet
    for (const x of [-3, -2.5, -2.25]) {
      r3f.trainX.set('TS-11', x);
      frame();
    }
    expect(h.trainX('TS-11')).toBe(-2.25);
    expect(h.stopFrameLog()).toEqual([-3, -2.5, -2.25]);
    frame();
    h.startFrameLog('TS-11');
    expect(h.stopFrameLog()).toEqual([]);
  });
});
