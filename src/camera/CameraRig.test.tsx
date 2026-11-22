import { act, render } from '@testing-library/react';
import { StrictMode } from 'react';
import { PerspectiveCamera, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cutawayActive } from '../scene/cutaway';
import { CameraRig, type CameraRequest } from './CameraRig';
import { PRESET_MS } from './flight';
import { PRESETS, type PresetId } from './presets';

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
function mount(reduced: boolean) {
  vi.stubGlobal('matchMedia', () => ({ matches: reduced, addEventListener() {}, removeEventListener() {} }));
  const camera = new PerspectiveCamera();
  r3f.state = { camera, gl: { domElement: document.createElement('canvas') } };
  const overlay = { current: null };
  const ui = (started: boolean, request: CameraRequest) => (
    <StrictMode>
      <CameraRig started={started} request={request} overlay={overlay} />
    </StrictMode>
  );
  const first = { id: 'overview', durationMs: PRESET_MS } as const;
  const view = render(ui(false, first));
  const frame = () => {
    const ordered = [...r3f.frames].sort((a, b) => a[1] - b[1]);
    for (const [fn] of ordered.filter(([, priority]) => priority < 1)) fn();
    const rendered = { eye: camera.position.clone(), cutaway: cutawayActive() };
    for (const [fn] of ordered.filter(([, priority]) => priority > 1)) fn();
    return rendered;
  };
  const go = (id: PresetId) => act(() => view.rerender(ui(true, { id, durationMs: PRESET_MS })));
  return { frame, go };
}

const at = (id: PresetId) => new Vector3(...PRESETS[id].eye);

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
