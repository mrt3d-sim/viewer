import { act, render } from '@testing-library/react';
import { StrictMode } from 'react';
import { PerspectiveCamera, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cutawayActive, getShellView } from '../scene/cutaway';
import { getFloor, type Floor } from '../scene/floors';
import { CameraRig, type CameraHandle, type CameraRequest } from './CameraRig';
import { PRESET_MS } from './flight';
import { NUDGE_MS } from './nudge';
import { FLY_IN_START, PRESETS, type PresetId } from './presets';

const r3f = vi.hoisted(() => ({ frames: new Map<() => void, number>(), state: {} as Record<string, unknown> }));

vi.mock('@react-three/fiber', async (importOriginal) => {
  const { useEffect } = await import('react');
  return {
    ...(await importOriginal<object>()),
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

vi.mock('@react-three/drei', async () => {
  const { useImperativeHandle, useState } = await import('react');
  const { Vector3 } = await import('three');
  return {
    OrbitControls: ({ ref }: { ref: React.Ref<unknown> }) => {
      const [controls] = useState(() => ({
        target: new Vector3(),
        minDistance: 0,
        maxDistance: Infinity,
        maxPolarAngle: Math.PI,
        enableDamping: true,
        update() {},
      }));
      useImperativeHandle(ref, () => controls, [controls]);
      return null;
    },
  };
});

afterEach(() => {
  r3f.frames.clear();
  vi.unstubAllGlobals();
});

/** The rig in StrictMode; `frame` returns what the composer (priority 1) would render. */
function mount(reduced: boolean, size = { width: 1280, height: 800 }, world = false) {
  vi.stubGlobal('matchMedia', () => ({ matches: reduced, addEventListener() {}, removeEventListener() {} }));
  const camera = new PerspectiveCamera();
  r3f.state = { camera, size, gl: { domElement: document.createElement('canvas') }, get: () => r3f.state };
  const overlay = { current: null };
  const commands: { current: CameraHandle | null } = { current: null };
  const ui = (started: boolean, request: CameraRequest) => (
    <StrictMode>
      <CameraRig start={FLY_IN_START} started={started} request={request} overlay={overlay} commands={commands} onOrbit={() => undefined} world={world} />
    </StrictMode>
  );
  const first = { id: 'overview', pose: PRESETS.overview, durationMs: PRESET_MS } as const;
  const view = render(ui(false, first));
  const frame = () => {
    const ordered = [...r3f.frames].sort((a, b) => a[1] - b[1]);
    for (const [fn] of ordered.filter(([, priority]) => priority < 1)) fn();
    const rendered = { eye: camera.position.clone(), cutaway: cutawayActive() };
    for (const [fn] of ordered.filter(([, priority]) => priority > 1)) fn();
    return rendered;
  };
  const go = (id: PresetId, floor?: Floor) => act(() => view.rerender(ui(true, { id, pose: PRESETS[id], floor, durationMs: PRESET_MS })));
  const resize = (next: { width: number; height: number }) => {
    r3f.state = { ...r3f.state, size: next };
    act(() => view.rerender(ui(false, first)));
  };
  return { frame, go, camera, resize, commands };
}

const at = (id: PresetId) => new Vector3(...PRESETS[id].eye);

describe('CameraRig lens', () => {
  it('follows the canvas aspect', () => {
    expect(mount(false).camera.fov).toBe(50);
    expect(mount(false, { width: 720, height: 900 }).camera.fov).toBeCloseTo(86, 1);
  });

  it('follows a resize of the canvas', () => {
    const { camera, resize } = mount(false);
    expect(camera.fov).toBe(50);
    resize({ width: 720, height: 900 });
    expect(camera.fov).toBeCloseTo(86, 1);
    resize({ width: 1440, height: 900 });
    expect(camera.fov).toBe(50);
  });
});

describe('CameraRig cutaway', () => {
  it('is open while it holds above the station during the splash', () => {
    expect(mount(false).frame().cutaway).toBe(true);
  });

  it.each(['concourse', 'platform'] as const)('reduced motion: the cut to %s switches the mode in the same rendered frame', (id) => {
    const { frame, go } = mount(true);
    go('overview');
    frame();
    expect(frame()).toEqual({ eye: at('overview'), cutaway: true });
    go(id);
    expect(frame(), 'the frame the crossfade copies').toEqual({ eye: at('overview'), cutaway: true });
    expect(frame()).toEqual({ eye: at(id), cutaway: false });
    go('overview');
    expect(frame()).toEqual({ eye: at(id), cutaway: false });
    expect(frame()).toEqual({ eye: at('overview'), cutaway: true });
  });
});

describe('CameraRig floor', () => {
  it.each([
    ['beside the station it stays over the streets round it', true, [-385, 5, 10], ['street', 'street'], 18.7],
    ['without those streets it leaves the floor, as ever', false, [-385, 5, 10], ['all', 'all'], 5],
    ['over the station it goes in', true, [-100, 14, 0], ['all', 'all'], 14],
  ] as const)('a move by hand to under the ground: %s', (_, world, eye, shown, y) => {
    const { frame, go, camera } = mount(true, undefined, world);
    go('floor-street');
    frame();
    frame();
    expect([getFloor(), getShellView()]).toEqual(['street', 'street']);
    camera.position.fromArray(eye);
    frame();
    expect([getFloor(), getShellView()]).toEqual(shown);
    expect(camera.position.y).toBeCloseTo(y);
  });

  it('the zoom button stays over the streets too, through the whole move', () => {
    const { frame, camera, commands } = mount(false, undefined, true);
    const now = vi.spyOn(performance, 'now');
    commands.current!.cut({ eye: [-385, 19, 10], target: [-385, 5, -20] }, 'street');
    commands.current!.run({ type: 'zoom', dir: 1 });
    for (const t of [0, NUDGE_MS / 2, NUDGE_MS, NUDGE_MS + 16]) {
      now.mockReturnValue(1000 + t);
      frame();
      expect([getFloor(), getShellView()]).toEqual(['street', 'street']);
    }
    now.mockRestore();
    expect(camera.position.y).toBeCloseTo(18.7);
  });

  it('reduced motion: the floor and its cut come with the view, not before', () => {
    const { frame, go } = mount(true);
    const shown = () => {
      frame();
      return [getFloor(), getShellView()];
    };
    go('overview');
    shown();
    expect(shown()).toEqual(['all', 'all']);
    go('floor-platform');
    frame();
    expect(getShellView(), 'the frame the crossfade copies').toBe('all');
    expect(shown()).toEqual(['platform', 'platform']);
    go('concourse');
    shown();
    expect(shown()).toEqual(['concourse', 'solid']);
    go('street-a');
    shown();
    expect(shown()).toEqual(['street', 'street']);
    // Something framed from above, on the floor the app asks for.
    go('overview', 'concourse');
    shown();
    expect(shown()).toEqual(['concourse', 'concourse']);
  });

  it('a flight marks its floor from the start', () => {
    const { go } = mount(false);
    go('floor-concourse');
    expect(getFloor()).toBe('concourse');
    go('platform');
    expect(getFloor()).toBe('platform');
  });
});
