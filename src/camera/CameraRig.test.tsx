import { act, render } from '@testing-library/react';
import { StrictMode } from 'react';
import { PerspectiveCamera, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cutawayActive, getShellView, outdoorsActive } from '../scene/cutaway';
import { getFloor, storedFloor, type Floor } from '../scene/floors';
import { inRect, VOIDS, WELLS } from '../scene/layout';
import { CameraRig, type CameraHandle, type CameraRequest } from './CameraRig';
import { PRESET_MS, shaftOf } from './flight';
import { framePose, NUDGE_MS } from './nudge';
import { FLY_IN_START, PRESETS, type CameraPose, type PresetId } from './presets';

const r3f = vi.hoisted(() => ({ frames: new Map<(state?: unknown, dt?: number) => void, number>(), state: {} as Record<string, unknown>, controls: { enabled: true } }));

vi.mock('@react-three/fiber', async (importOriginal) => {
  const { useEffect } = await import('react');
  return {
    ...(await importOriginal<object>()),
    useThree: (select: (s: unknown) => unknown) => select(r3f.state),
    useFrame: (fn: (state?: unknown, dt?: number) => void, priority = 0) =>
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
        enabled: true,
        update() {},
      }));
      useImperativeHandle(ref, () => (r3f.controls = controls), [controls]);
      return null;
    },
  };
});

afterEach(() => {
  r3f.frames.clear();
  vi.unstubAllGlobals();
});

/** The rig in StrictMode; `frame` returns what the composer (priority 1) would render. */
function mount(reduced: boolean, size = { width: 1280, height: 800 }, world = false, asked: PresetId = 'overview', onOrbit: (on: boolean) => void = () => undefined, offsetX = 0, overlay: { current: HTMLCanvasElement | null } = { current: null }, floor: Floor = 'all') {
  vi.stubGlobal('matchMedia', () => ({ matches: reduced, addEventListener() {}, removeEventListener() {} }));
  const camera = new PerspectiveCamera();
  r3f.state = { camera, size, gl: { domElement: document.createElement('canvas') }, get: () => r3f.state };
  const commands: { current: CameraHandle | null } = { current: null };
  const ui = (started: boolean, request: CameraRequest) => (
    <StrictMode>
      <CameraRig start={FLY_IN_START} floor={floor} started={started} request={request} overlay={overlay} commands={commands} onOrbit={onOrbit} world={world} offsetX={offsetX} />
    </StrictMode>
  );
  const first = { id: asked, pose: PRESETS[asked], durationMs: PRESET_MS };
  const view = render(ui(false, first));
  const frame = () => {
    const ordered = [...r3f.frames].sort((a, b) => a[1] - b[1]);
    for (const [fn] of ordered.filter(([, priority]) => priority < 1)) fn(undefined, 1 / 60);
    const rendered = { eye: camera.position.clone(), cutaway: cutawayActive() };
    for (const [fn] of ordered.filter(([, priority]) => priority > 1)) fn();
    return rendered;
  };
  let asking: CameraRequest = first;
  const show = (pose: CameraPose, id: PresetId | null, floor?: Floor, started = true) => act(() => view.rerender(ui(started, (asking = { id, pose, floor, durationMs: PRESET_MS }))));
  const go = (id: PresetId, floor?: Floor) => show(PRESETS[id], id, floor);
  const resize = (next: { width: number; height: number }) => {
    r3f.state = { ...r3f.state, size: next };
    act(() => view.rerender(ui(false, first)));
  };
  /** The panel beside the picture changes. */
  const dock = (px: number) => {
    offsetX = px;
    act(() => view.rerender(ui(true, asking)));
  };
  return { frame, show, go, camera, resize, dock, commands, unmount: view.unmount };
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

describe('CameraRig lent', () => {
  it.each([
    ['platform', 0],
    ['floor-concourse', 0],
    // Under the street, though the streets are in the picture.
    ['ent-a', 0],
    // Beside the open panel.
    ['street-a', 160],
  ] as const)('only the borrower moves it, over the streets when it says so; then "%s" is back: view, floor, cut, lens and hand', (id, offsetX) => {
    const onOrbit = vi.fn();
    const { frame, go, camera, commands } = mount(false, { width: 720, height: 900 }, true, 'overview', onOrbit, offsetX);
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    go(id);
    frame();
    now.mockReturnValue(PRESET_MS);
    for (let i = 0; i < 60; i++) frame();
    commands.current!.run({ type: 'orbit', on: true });
    const seen = () => [camera.position.toArray(), getFloor(), getShellView(), outdoorsActive(), camera.fov, camera.view?.enabled ? camera.view.offsetX : 0, r3f.controls.enabled];
    const before = seen();
    expect(before.slice(5)).toEqual([offsetX, true]);
    const drawn = before.slice(1, 4);
    const borrower = vi.fn((lens: PerspectiveCamera) => {
      lens.position.set(-450, 22, 3);
      lens.fov = 20;
      lens.setViewOffset(720, 900, 0, 40, 720, 900);
    });
    const loan = commands.current!.lend(borrower)!;
    expect(loan).toMatchObject({ home: { eye: PRESETS[id].eye }, outside: id === 'street-a' });
    expect(seen(), 'nothing has moved').toEqual([...before.slice(0, 6), false]);
    expect(onOrbit).toHaveBeenLastCalledWith(false);
    now.mockReturnValue(PRESET_MS + 5000);
    frame();
    frame();
    expect(borrower).toHaveBeenCalledTimes(2);
    expect(borrower.mock.lastCall).toEqual([camera, { width: 720, height: 900 }]);
    expect(seen(), 'the floor of the moment stays').toEqual([[-450, 22, 3], ...drawn, 20, 0, false]);
    expect(camera.view).toMatchObject({ enabled: true, offsetY: 40 });
    loan.streets(true);
    frame();
    expect(seen().slice(1, 4)).toEqual(['street', 'street', true]);
    loan.streets(false);
    frame();
    expect(seen().slice(1, 4)).toEqual(drawn);
    const asked = borrower.mock.calls.length;
    loan.end(300);
    frame();
    frame();
    expect(seen()).toEqual(before);
    expect(borrower).toHaveBeenCalledTimes(asked);
    now.mockRestore();
  });

  it('in the middle of a flight it stays where it is, and goes back to where that flight was going', () => {
    const { frame, go, camera, commands } = mount(false, undefined, true);
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    go('street-a');
    frame();
    now.mockReturnValue(PRESET_MS);
    frame();
    go('concourse');
    frame();
    now.mockReturnValue(PRESET_MS * 1.5);
    frame();
    const [eye, turn] = [camera.position.clone(), camera.quaternion.clone()];
    const loan = commands.current!.lend(() => undefined)!;
    expect([camera.position, camera.quaternion.angleTo(turn)]).toEqual([eye, 0]);
    expect(loan).toMatchObject({ home: { eye: PRESETS.concourse.eye }, outside: false });
    loan.streets(true);
    frame();
    loan.streets(false);
    frame();
    expect([getFloor(), getShellView(), outdoorsActive()]).toEqual(['concourse', 'solid', false]);
    loan.end(0);
    frame();
    expect(camera.position).toEqual(at('concourse'));
    now.mockRestore();
  });

  it('the panel changes meanwhile: it comes back beside the new one', () => {
    const { frame, go, dock, camera, commands } = mount(false, undefined, true, 'overview', undefined, 160);
    go('platform');
    for (let i = 0; i < 60; i++) frame();
    expect(camera.view?.offsetX).toBe(160);
    const loan = commands.current!.lend(() => undefined)!;
    expect(loan.offset()).toEqual({ x: 160, y: 0 });
    dock(40);
    expect(loan.offset()).toEqual({ x: 40, y: 0 });
    loan.end(0);
    frame();
    expect(camera.view?.offsetX).toBe(40);
  });

  it.each(['a key', 'a view asked for'])('%s between its end and the next picture does not keep it', (what) => {
    const { frame, go, commands } = mount(false, undefined, true);
    go('platform');
    frame();
    commands.current!.lend(() => undefined)!.end(300);
    if (what === 'a key') commands.current!.run({ type: 'zoom', dir: 1 });
    else go('concourse');
    frame();
    expect(r3f.controls.enabled).toBe(true);
  });

  it('the scene goes while it is over the streets: the page keeps the floor from before', () => {
    const { frame, go, commands, unmount } = mount(false, undefined, true);
    go('platform');
    for (let i = 0; i < 3; i++) frame();
    const loan = commands.current!.lend(() => undefined)!;
    loan.streets(true);
    frame();
    expect(getFloor()).toBe('street');
    loan.end(300);
    unmount();
    expect([getFloor(), storedFloor()]).toEqual(['platform', 'platform']);
    sessionStorage.clear();
  });

  it('ended while one picture melts into the next, it fades from what is on the screen', () => {
    const drawn: (string | number)[] = [];
    const overlay = document.createElement('canvas');
    const context = { globalAlpha: 1, drawImage: () => drawn.push(context.globalAlpha) };
    const melt = { cancel: vi.fn(() => void (overlay.style.opacity = '0')) };
    const animate = vi.fn(() => ({}));
    Object.assign(overlay, { getContext: () => context, getAnimations: () => [melt], animate });
    document.body.append(overlay);
    let width = 0;
    // Setting it empties a canvas.
    Object.defineProperty(overlay, 'width', { get: () => width, set: (px: number) => drawn.push(`${(width = px)} px`) });
    const { frame, go, commands } = mount(false, undefined, true, 'overview', undefined, 0, { current: overlay });
    go('platform');
    frame();
    const loan = commands.current!.lend(() => undefined)!;
    loan.streets(true);
    frame();
    expect(drawn).toEqual(['300 px', 1]);
    expect(animate).toHaveBeenLastCalledWith([{ opacity: 1 }, { opacity: 0 }], { duration: 800 });
    // A quarter of the way.
    overlay.style.opacity = '0.75';
    loan.end(300);
    frame();
    expect(drawn.slice(2)).toEqual([0.25]);
    expect(animate).toHaveBeenLastCalledWith([{ opacity: 1 }, { opacity: 0 }], { duration: 300 });
    overlay.remove();
  });

  it('lent twice, as React does when it tries an effect: the second has it', () => {
    const { frame, commands } = mount(false);
    commands.current!.lend(() => undefined)!.end(300);
    const borrower = vi.fn();
    commands.current!.lend(borrower);
    frame();
    frame();
    expect(borrower).toHaveBeenCalledTimes(2);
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
    ['before it started: the floor asked for', '?floor=platform', null, 'platform', '?floor=platform'],
    ['before it started: that of the object asked for', '?focus=ESC-P2', null, 'platform', '?focus=ESC-P2'],
    ['after that: the floor in view, which the way back opens', '?floor=platform', 'concourse', 'concourse', '?floor=concourse'],
    ['after that: the floor in view, not that of the object', '?focus=ESC-P2', 'concourse', 'concourse', '?replay=off&floor=concourse'],
    ['with the object in view: it stays in the address', '?focus=ESC-P2', 'platform', 'platform', '?focus=ESC-P2'],
  ] as const)('what it leaves when it goes %s', (_, address, view, left, after) => {
    history.replaceState(null, '', `/${address}`);
    const { commands, go, unmount } = mount(false, undefined, false, address === '?floor=platform' ? 'platform' : 'street-a');
    expect(getFloor(), 'where it waits').toBe('all');
    if (view) go('platform');
    act(() => commands.current!.cut(PRESETS[view ?? 'concourse'], view ?? 'concourse'));
    unmount();
    expect([getFloor(), location.search]).toEqual([left, after]);
    sessionStorage.clear();
    history.replaceState(null, '', '/');
  });

  it('waits on the floor of the first view, also where its own place is over the whole station', () => {
    const { unmount } = mount(false, undefined, false, 'floor-street', undefined, 0, undefined, 'street');
    expect(getFloor()).toBe('street');
    unmount();
    sessionStorage.clear();
  });

  it('a view chosen by key under the loading screen is the floor it leaves, and the one the way back opens', () => {
    const { show, unmount } = mount(false, undefined, false, 'street-a');
    show(PRESETS.concourse, 'concourse', undefined, false);
    unmount();
    expect([getFloor(), storedFloor()]).toEqual(['concourse', 'concourse']);
    sessionStorage.clear();
  });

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

  const ESC_C1 = [-153.8, 14.65, -23.66];
  const ESC_P1 = [-31.2, 5.65, -1.4];
  it.each([
    // Every pose of a film is a cut.
    ['a cut onto the escalator of Entrance A', ESC_C1, [], [['concourse', 'solid']]],
    ['a cut onto the escalator to the platform', ESC_P1, [], [['platform', 'solid']]],
    ['by hand from the concourse down to the platform', [-31.2, 9, -1.4], [[-31.2, 7, -1.4], ESC_P1, [-31.2, 3.2, -1.4]], [['concourse', 'solid'], ['concourse', 'solid'], ['concourse', 'solid'], ['platform', 'solid']]],
    ['by hand from the concourse into an opening and back', [0, 9, 0], [[0, 7, 0], [0, 9, 0]], [['concourse', 'solid'], ['concourse', 'solid'], ['concourse', 'solid']]],
  ] as const)('stays solid on the stairs: %s', (_, [x, y, z], byHand, shown) => {
    const { frame, show, camera } = mount(true);
    show({ eye: [x, y, z], target: [x + 5, y - 1, z] }, null);
    frame();
    const seen = [camera.position.toArray(), ...byHand].map((eye) => {
      camera.position.fromArray(eye);
      frame();
      return [getFloor(), getShellView()];
    });
    expect(seen).toEqual(shown);
  });

  it.each([true, false])('a train framed from over an opening is seen from above, also when it is chosen again (reduced motion: %s)', (reduced) => {
    const { frame, show, camera } = mount(reduced);
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    // Entrance A's street view until batch A7.2: framed from its side the eye is over an opening, from today's view it is not.
    const pose = framePose([0, 0.7, -6.6], { eye: [-246, 20.5, -16], target: [-232, 18.6, -22.4] });
    expect(shaftOf(new Vector3(...pose.eye))).toBe('platform');
    for (const ms of [0, 5000]) {
      show({ ...pose }, null, 'platform');
      for (const at of [0, PRESET_MS / 2, PRESET_MS, PRESET_MS + 16]) {
        now.mockReturnValue(ms + at);
        frame();
      }
      expect(camera.position.toArray()).toEqual(pose.eye);
      expect([getFloor(), getShellView()]).toEqual(['platform', 'platform']);
    }
    now.mockRestore();
  });

  it.each([
    ['floor-platform', 'platform', [0, 6.7]],
    ['floor-concourse', 'concourse', [-153.5, 17]],
  ] as const)('%s seen from above stays open when the eye passes over an opening', (id, floor, [x, y]) => {
    const { frame, go, camera } = mount(true);
    go(id);
    frame();
    const [opening] = (floor === 'platform' ? VOIDS : WELLS).filter((r) => inRect(r, x, (r.z[0] + r.z[1]) / 2));
    for (const z of [opening!.z[0] - 1, (opening!.z[0] + opening!.z[1]) / 2, opening!.z[1] + 1]) {
      camera.position.set(x, y, z);
      frame();
      expect([getFloor(), getShellView()], `z ${z}`).toEqual([floor, floor]);
    }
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
