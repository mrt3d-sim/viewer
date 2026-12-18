import { act } from '@testing-library/react';
import { Group, Object3D, Vector3 } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Train } from '../contracts/types';
import { TRACK_Z } from '../scene/layout';
import { mountScene, type TestRoot } from '../scene/testRoot';
import { I18nProvider } from '../i18n/I18nProvider';
import { StoreProvider } from '../state/StoreProvider';
import { createStationStore, type StationStore } from '../state/store';
import { makeDelta, makeSnapshot } from '../state/testMessages';
import { Trains } from './Trains';

const loop = vi.hoisted(() => ({ frames: [] as ((state: unknown, delta: number) => void)[] }));

vi.mock('@react-three/fiber', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useFrame: (cb: (state: unknown, delta: number) => void) => {
    loop.frames.push(cb);
  },
}));

let reduced = false;
beforeEach(() => {
  reduced = false;
  loop.frames = [];
  vi.stubGlobal('matchMedia', () => ({
    get matches() {
      return reduced;
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
  vi.unstubAllGlobals();
});

/** A car with the assets door convention (README "Door leaves"): eight leaves per side, panels at z ±1.465. */
function fakeCar(prefix: string): Object3D {
  const car = new Group();
  car.name = prefix;
  for (const [side, z] of [['right', 1.465], ['left', -1.465]] as const) {
    const doors = new Group();
    doors.name = `${prefix}-doors-${side}`;
    for (const [n, cx] of [-7.5, -2.5, 2.5, 7.5].entries()) {
      for (const ab of ['a', 'b'] as const) {
        const leaf = new Object3D();
        leaf.name = `${prefix}-door-${side}-${n + 1}${ab}`;
        leaf.userData = { slideAxis: 'x', slideDistance: ab === 'a' ? -0.63 : 0.63 };
        const panel = new Object3D();
        panel.name = `${leaf.name}-panel`;
        panel.position.set(cx + (ab === 'a' ? -0.315 : 0.315), 2, z);
        leaf.add(panel);
        doors.add(leaf);
      }
    }
    car.add(doors);
  }
  const vestibules = new Object3D();
  vestibules.name = `${prefix}-vestibules`;
  const interior = new Object3D();
  interior.name = `${prefix}-interior`;
  interior.userData = { showWhen: 'doorsOpen or cameraNear', hideWhileShown: vestibules.name };
  car.add(vestibules, interior);
  return car;
}

function train(id: string, track: 1 | 2, state: Train['state']): Train {
  return { id, track, state, position_m: 150, load: 0, delay_s: 0 } as Train;
}

interface Mounted {
  root: TestRoot;
  store: StationStore;
  frame(ms: number): void;
  /** Leaves of a consist that moved: their panels' world z and how far each moved in its own frame. */
  opened(id: string): { z: number; moved: number }[];
}

async function mount(trains: Train[]): Promise<Mounted> {
  const store = createStationStore();
  store.receive(makeSnapshot(1, { trains }));
  const root = await mountScene(
    <I18nProvider initialLang="id">
      <StoreProvider store={store}>
        <Trains head={fakeCar('ratangga-head-body')} middle={fakeCar('ratangga-middle')} />
      </StoreProvider>
    </I18nProvider>,
    [0, 10, 60],
    [0, 0, 0],
  );
  cleanups.push(root.unmount);
  return {
    root,
    store,
    frame(ms) {
      act(() => {
        for (const f of loop.frames) f(root.state, ms / 1000);
      });
    },
    opened(id) {
      const consist = root.state.scene.getObjectByName(`consist-${id}`)!;
      consist.updateMatrixWorld(true);
      const out: { z: number; moved: number }[] = [];
      consist.traverse((o) => {
        if (!/-door-(left|right)-\d[ab]$/.test(o.name) || o.position.x === 0) return;
        out.push({ z: o.children[0]!.getWorldPosition(new Vector3()).z, moved: Math.abs(o.position.x) });
      });
      return out;
    },
  };
}

describe('train doors', () => {
  it.each([1, 2] as const)('track %s opens all 24 platform-side doors (48 leaves), none on the track side', async (track) => {
    const m = await mount([train('TS-01', track, 'doors_open')]);
    m.frame(1000);
    const opened = m.opened('TS-01');
    expect(opened).toHaveLength(48);
    // Platform is the island between the tracks: platform-side panels are nearer z = 0 than the track centre.
    for (const leaf of opened) {
      expect(Math.abs(leaf.z)).toBeLessThan(Math.abs(TRACK_Z[track]));
      expect(leaf.moved).toBeCloseTo(0.63, 6);
    }
  });

  it('slides over 800 ms in step with the PSD, and closes when the train leaves boarding', async () => {
    const m = await mount([train('TS-01', 1, 'boarding'), train('TS-02', 2, 'approaching')]);
    m.frame(400);
    for (const leaf of m.opened('TS-01')) expect(leaf.moved).toBeCloseTo(0.315, 6);
    expect(m.opened('TS-02')).toHaveLength(0);
    m.frame(400);
    for (const leaf of m.opened('TS-01')) expect(leaf.moved).toBeCloseTo(0.63, 6);

    m.store.receive(makeDelta(2, { trains: [train('TS-01', 1, 'doors_closed')] }));
    m.frame(200);
    expect(m.opened('TS-01')).toHaveLength(48);
    m.frame(600);
    expect(m.opened('TS-01')).toHaveLength(0);
  });

  it('snaps open and shut under reduced motion', async () => {
    reduced = true;
    const m = await mount([train('TS-01', 2, 'doors_open')]);
    m.frame(1);
    for (const leaf of m.opened('TS-01')) expect(leaf.moved).toBeCloseTo(0.63, 6);
    expect(m.opened('TS-01')).toHaveLength(48);
    m.store.receive(makeDelta(2, { trains: [train('TS-01', 2, 'departing')] }));
    m.frame(1);
    expect(m.opened('TS-01')).toHaveLength(0);
  });

  it('shows the interior while the doors are open or the camera is near, the vestibules otherwise (decision 135)', async () => {
    const m = await mount([train('TS-01', 1, 'approaching')]);
    const shown = () => {
      const out: boolean[] = [];
      m.root.state.scene.getObjectByName('consist-TS-01')!.traverse((o) => {
        if (o.name.endsWith('-interior')) out.push(o.visible);
        if (o.name.endsWith('-vestibules')) out.push(!o.visible);
      });
      return out;
    };
    m.frame(16);
    expect(shown()).toHaveLength(12);
    expect(shown().every((v) => !v)).toBe(true);
    m.store.receive(makeDelta(2, { trains: [train('TS-01', 1, 'doors_open')] }));
    m.frame(16);
    expect(shown().every(Boolean)).toBe(true);
    m.store.receive(makeDelta(3, { trains: [train('TS-01', 1, 'departing')] }));
    m.frame(1000);
    expect(shown().every((v) => !v)).toBe(true);
    // On the platform beside the train: shown with the doors shut.
    m.root.state.camera.position.set(-10, 1.7, -3);
    m.frame(16);
    expect(shown().every(Boolean)).toBe(true);
  });
});
