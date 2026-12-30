import { act } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { BoxGeometry, DoubleSide, FrontSide, Group, Mesh, MeshStandardMaterial, Object3D, Texture, Vector3 } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Train } from '../contracts/types';
import { ROOMS } from '../scene/FloorMirror';
import { TRACK_Z, type Track } from '../scene/layout';
import { createPlaceholderAssets, MATERIAL_TOKENS } from '../scene/Placeholders';
import { Psd, psdLeaves } from '../scene/Psd';
import { mountScene, type TestRoot } from '../scene/testRoot';
import { I18nProvider } from '../i18n/I18nProvider';
import { FakeWebSocket, FakeWebSocketCtor } from '../source/fakeWebSocket';
import { parseRecording } from '../source/replaySource';
import { createSiteSource } from '../source/siteSource';
import { StoreProvider } from '../state/StoreProvider';
import { createStationStore, type StationStore } from '../state/store';
import { makeDelta, makeSnapshot } from '../state/testMessages';
import { DOOR_SLIDE_MS } from './doors';
import { Trains, trainsNow } from './Trains';
import { seeInside } from './windows';

let reduced = false;
beforeEach(() => {
  reduced = false;
  vi.useFakeTimers();
  FakeWebSocket.reset();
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
  vi.useRealTimers();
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

function train(id: string, track: Track, state: Train['state'], position_m = 150): Train {
  return { id, track, state, position_m, load: 0, delay_s: 0 } as Train;
}

function withTrain(): StationStore {
  const store = createStationStore();
  store.receive(makeSnapshot(1, { trains: [train('TS-01', 1, 'boarding')] }));
  return store;
}

interface Mounted {
  root: TestRoot;
  store: StationStore;
  /** Lets the time pass, with the messages that fall in it, and draws one frame. */
  frame(ms: number): void;
  /** Leaves of a consist that moved: their panels' world z and how far each moved in its own frame. */
  opened(id: string): { z: number; moved: number }[];
}

async function mount(trains: Train[]): Promise<Mounted> {
  const store = createStationStore();
  if (trains.length > 0) store.receive(makeSnapshot(1, { trains }));
  const root = await mountScene(
    <I18nProvider initialLang="id">
      <StoreProvider store={store}>
        <Trains head={fakeCar('ratangga-head-body')} middle={fakeCar('ratangga-middle')} />
        <Psd panel={createPlaceholderAssets().props['psd-panel']} />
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
      act(() => vi.advanceTimersByTime(ms));
      root.state.advance(performance.now() / 1000);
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

it('the inside of a car gives way where it lies in one plane with the body: the ends flickered in the gap between two cars; its panes show it', async () => {
  const car = (prefix: string): Object3D => {
    const car = fakeCar(prefix);
    for (const name of ['mat.train-body', 'interior.lining', 'interior.screen_glass', 'interior.floor', 'interior.window', 'livery.glass', 'livery.door-leaf']) {
      const material = new MeshStandardMaterial({ side: DoubleSide, transparent: name === 'interior.screen_glass', opacity: 0.35 });
      material.name = name;
      car.add(new Mesh(new BoxGeometry(19.6, 3, 2.8), material));
    }
    return car;
  };
  const root = await mountScene(
    <I18nProvider initialLang="id">
      <StoreProvider store={withTrain()}>
        <Trains head={car('ratangga-head-body')} middle={car('ratangga-middle')} />
      </StoreProvider>
    </I18nProvider>,
    [0, 10, 60],
    [0, 0, 0],
  );
  cleanups.push(root.unmount);
  const all = (name: string) => (root.state.scene.getObjectsByProperty('isMesh', true) as Mesh<BoxGeometry, MeshStandardMaterial>[]).filter(({ material }) => material.name === name);
  const offsets = (name: string) => all(name).map(({ material }) => (material.polygonOffset ? Math.sign(material.polygonOffsetFactor) : 0));
  expect(offsets('interior.lining')).toEqual(Array(6).fill(1));
  expect(offsets('mat.train-body')).toEqual(Array(6).fill(0));
  const lit = (name: string) => all(name).map(({ material, geometry }) => material.onBeforeCompile === seeInside && geometry.hasAttribute('along'));
  expect(['livery.glass', 'livery.door-leaf', 'interior.floor', 'interior.window'].flatMap(lit)).toEqual(Array(24).fill(true));
  expect(lit('mat.train-body')).toEqual(Array(6).fill(false));
  expect(all('interior.screen_glass').map(({ material: { side, opacity } }) => [side, opacity]), 'and one looks through the panes in it as through the screen doors').toEqual(Array(6).fill([FrontSide, MATERIAL_TOKENS.glass.opacity]));
  expect(all('interior.lining')[0]!.material.side).toBe(DoubleSide);
  const { picture } = ROOMS[1]!;
  const mirrors = (name: string) => all(name).map(({ material }) => material.envMap === picture.value);
  expect(all('mat.train-body')[0]!.material.envMap).toBeNull();
  picture.value = new Texture();
  expect(['mat.train-body', 'livery.glass', 'interior.lining'].flatMap(mirrors), 'it mirrors the platform, once its picture is there').toEqual(Array(18).fill(true));
  expect(all('interior.lining')[0]!.material.envMapIntensity, 'less inside').toBeLessThan(all('mat.train-body')[0]!.material.envMapIntensity);
  picture.value = null;
});

it('the models for close by join a train whose doors stand open: theirs stand as far open, and the train does not move', async () => {
  const [far, near] = [0, 1].map(() => ({ head: fakeCar('ratangga-head-body'), middle: fakeCar('ratangga-middle') }));
  for (const car of [far!.head, near!.head]) car.add(new Mesh(new BoxGeometry(19.6, 3, 2.8), new MeshStandardMaterial()));
  const panel = createPlaceholderAssets().props['psd-panel'];
  const store = withTrain();
  const scene = (close: boolean) => (
    <I18nProvider initialLang="id">
      <StoreProvider store={store}>
        <Trains head={far!.head} middle={far!.middle} {...(close ? { nearHead: near!.head, nearMiddle: near!.middle } : {})} />
        <Psd panel={panel} />
      </StoreProvider>
    </I18nProvider>
  );
  const root = await mountScene(scene(false), [0, 10, 60], [0, 0, 0]);
  cleanups.push(root.unmount);
  const frame = (ms: number) => (act(() => vi.advanceTimersByTime(ms)), root.state.advance(performance.now() / 1000));
  frame(DOOR_SLIDE_MS / 2);
  const consist = root.state.scene.getObjectByName('consist-TS-01')!;
  consist.position.x = 1;
  const open = () => {
    const leaves: number[] = [];
    consist.traverse((o) => void (/-door-(left|right)-\d[ab]$/.test(o.name) && o.position.x !== 0 && leaves.push(Math.abs(o.position.x))));
    return leaves;
  };
  expect(open()).toEqual(Array(48).fill(expect.closeTo(0.315)));
  root.render(scene(true));
  expect(open()).toEqual(Array(96).fill(expect.closeTo(0.315)));
  expect([consist.position.x, consist.visible]).toEqual([1, true]);
  consist.position.x = 0;
  frame(DOOR_SLIDE_MS / 2);
  expect(open()).toEqual(Array(96).fill(expect.closeTo(0.63)));
  const inside = consist.children.flatMap((car) => car.children.filter(({ name }) => name.endsWith('-interior')));
  expect(inside.map(({ visible }) => visible)).toEqual(Array(12).fill(true));
});

it.each<[Train['state'], metres: number]>([
  ['arriving', 6.4],
  ['departing', 3.6],
])('a train that is %s 30 m from its stop is drawn where it brakes or pulls away', async (state, metres) => {
  const m = await mount([train('TS-01', 1, state, 180)]);
  m.frame(16);
  expect(m.root.state.scene.getObjectByName('consist-TS-01')!.position.x).toBeCloseTo(-metres, 6);
});

describe('train doors', () => {
  it.each([1, 2] as const)('track %s opens all 24 platform-side doors (48 leaves), none on the track side', async (track) => {
    const m = await mount([train('TS-01', track, 'doors_open')]);
    m.frame(DOOR_SLIDE_MS);
    const opened = m.opened('TS-01');
    expect(opened).toHaveLength(48);
    // Platform is the island between the tracks: platform-side panels are nearer z = 0 than the track centre.
    for (const leaf of opened) {
      expect(Math.abs(leaf.z)).toBeLessThan(Math.abs(TRACK_Z[track]));
      expect(leaf.moved).toBeCloseTo(0.63, 6);
    }
  });

  it('slides in step with the PSD, and closes when the train leaves boarding', async () => {
    const m = await mount([train('TS-01', 1, 'boarding'), train('TS-02', 2, 'approaching')]);
    m.frame(DOOR_SLIDE_MS / 2);
    for (const leaf of m.opened('TS-01')) expect(leaf.moved).toBeCloseTo(0.315, 6);
    expect(m.opened('TS-02')).toHaveLength(0);
    m.frame(DOOR_SLIDE_MS / 2);
    for (const leaf of m.opened('TS-01')) expect(leaf.moved).toBeCloseTo(0.63, 6);

    m.store.receive(makeDelta(2, { trains: [train('TS-01', 1, 'doors_closed')] }));
    m.frame(DOOR_SLIDE_MS / 4);
    expect(m.opened('TS-01')).toHaveLength(48);
    m.frame((DOOR_SLIDE_MS * 3) / 4);
    expect(m.opened('TS-01')).toHaveLength(0);
  });

  it('tells those who want to get on where the train is and how far its doors stand open', async () => {
    const m = await mount([train('TS-00', 1, 'departing', -600), train('TS-01', 1, 'boarding'), train('TS-02', 1, 'approaching', 900)]);
    m.frame(DOOR_SLIDE_MS / 2);
    expect(trainsNow, 'the nearest one').toEqual({ 1: { id: 'TS-01', x: 0, open: 0.5, state: 'boarding', load: expect.any(Number) }, 2: null });
    expect(m.root.state.internal.subscribers.some(({ priority }) => priority < -0.2), 'before those who walk').toBe(true);
    m.frame(DOOR_SLIDE_MS / 2);
    expect(trainsNow[1]).toMatchObject({ id: 'TS-01', open: 1 });
    m.store.receive(makeDelta(2, { trains: [train('TS-01', 1, 'doors_closed')] }));
    m.frame(DOOR_SLIDE_MS);
    expect(trainsNow[1]).toMatchObject({ id: 'TS-01', open: 0, state: 'doors_closed' });
    m.store.receive(makeSnapshot(3, { trains: [] }));
    m.frame(16);
    m.root.unmount();
    expect(trainsNow).toEqual({ 1: null, 2: null });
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

const PEAK = readFileSync('public/mock/bhi-weekday-am-peak.ndjson', 'utf8');
/** A consist this near its stop stands behind screen doors or passes them. */
const AT_PLATFORM_M = 120;

/** Draws frames and notes when a train moves with a door open, stands at the platform with its doors shut, or has a door that jumps. */
function watch(m: Mounted) {
  const seen = { rollsIn: [] as string[], rollsOut: [] as string[], waits: [] as string[], jumps: [] as string[], opened: 0 };
  const last = new Map<Object3D, { x: number; open: number }>();
  const leaves = new Map<Object3D, Object3D[]>();
  const consists = m.root.state.scene.getObjectByName('trains')!;
  const note = (list: string[], text: string) => {
    if (list.at(-1) !== text) list.push(text);
  };

  function openOf(consist: Object3D): number {
    if (!leaves.has(consist)) leaves.set(consist, consist.getObjectsByProperty('type', 'Object3D').filter((o) => /-door-(left|right)-\d[ab]$/.test(o.name)));
    return Math.max(...leaves.get(consist)!.map((l) => Math.abs(l.position.x))) / 0.63;
  }

  return {
    seen,
    frames(ms: number, fps = 60): void {
      for (let t = 0; t < ms; t += 1000 / fps) {
        m.frame(1000 / fps);
        const { trains, sim_time } = m.store.getState().station!.snapshot;
        const behind: Record<Track, number> = { 1: 0, 2: 0 };
        for (const { id, track, state } of trains) {
          // `getObjectByName` would go through every part of every car on each frame: half of the time of this test.
          const consist = consists.children.flatMap((pickable) => pickable.children).find((c) => c.name === `consist-${id}`)!;
          const now = { x: consist.position.x, open: openOf(consist) };
          if (Math.abs(now.x) <= AT_PLATFORM_M) behind[track as Track] = Math.max(behind[track as Track], now.open);
          const before = last.get(consist);
          last.set(consist, now);
          if (!before) continue;
          const boards = state === 'doors_open' || state === 'boarding';
          if (now.x !== before.x) {
            if (now.open > 0 || before.open > 0) note(Math.abs(now.x) < Math.abs(before.x) ? seen.rollsIn : seen.rollsOut, `${id} ${sim_time}`);
          } else if (boards && now.x === 0 && now.open === 0) note(seen.waits, `${id} ${sim_time}`);
          // The last step of a slide that ends in time is a small one.
          if (Math.abs(now.open - before.open) > (now.open === 0 ? 0.02 : 0.1)) note(seen.jumps, `${id} ${sim_time}`);
          if (now.open === 1 && before.open < 1) seen.opened += 1;
        }
        for (const track of [1, 2] as const) {
          const off = Math.max(...psdLeaves[track].map((l) => Math.abs(Math.abs(l.object.position.x - l.closedX) - behind[track])));
          expect(off, 'every screen door in step with the train behind it, shut without one').toBeLessThan(1e-6);
        }
      }
    },
  };
}

describe('doors open when the train stands still and are shut before it moves', () => {
  it.each([
    ['the recording', 1],
    ['the live view', 1],
    ['the live view', 45],
    ['the live view', 60],
  ])('%s at %i×', async (from, rate) => {
    const m = await mount([]);
    const { messages, at, length } = parseRecording(PEAK);
    const source = createSiteSource({
      store: m.store,
      url: 'ws://api',
      replay: from === 'the recording' ? { show: 'peak', t0: Date.now() / 1000 } : null,
      load: () => Promise.resolve(PEAK),
      loadPast: () => Promise.resolve(undefined),
      WebSocketImpl: FakeWebSocketCtor,
    });
    source.start();
    cleanups.push(() => source.stop());
    // One message starts the next: with all of them waiting, the fake clock searches a thousand timers on every frame.
    const send = (i: number): void => {
      const recorded = messages[i];
      if (!recorded) return;
      const message = recorded.clock ? { ...recorded, clock: { ...recorded.clock, multiplier: rate } } : recorded;
      setTimeout(() => {
        FakeWebSocket.instances[0]!.message(message);
        send(i + 1);
      }, ((at[i]! - (at[i - 1] ?? 0)) * 1000) / rate);
    };
    if (from === 'the live view') send(0);
    await act(() => vi.advanceTimersByTimeAsync(0));

    const ride = watch(m);
    ride.frames(((length - 1) * 1000) / rate, rate === 1 ? 20 : 60);
    // TS-11 stands there from the start; ten trains come after it.
    expect(ride.seen).toEqual({ rollsIn: [], rollsOut: [], waits: [], jumps: [], opened: 11 });
  }, 60_000);

  it.each<[string, Train[][]]>([
    ['a stream that comes back when the train has left', [[train('TS-01', 1, 'boarding')], [train('TS-01', 1, 'departing', 190)]]],
    ['a stream that comes back when the train is gone', [[train('TS-01', 1, 'boarding')], []]],
    ['a jump to the next train on that track', [[train('TS-01', 1, 'boarding')], [train('TS-02', 1, 'arriving', 190)], [train('TS-02', 1, 'arriving', 182.5)]]],
    ['a train held outside while the one before it boards', [[train('TS-01', 1, 'boarding')], ...[600, 596, 592].map((x) => [train('TS-01', 1, 'boarding'), train('TS-02', 1, 'approaching', x)])]],
  ])('%s', async (_case, steps) => {
    const m = await mount([]);
    const ride = watch(m);
    steps.forEach((trains, i) => {
      act(() => m.store.receive(makeSnapshot(i, { trains })));
      // The first one has its doors open before the next message.
      ride.frames(i === 0 ? DOOR_SLIDE_MS + 100 : 1000);
    });
    expect(ride.seen).toMatchObject({ rollsIn: [], rollsOut: [], waits: [], opened: 1 });
  });

  it('a train that left and came back while the tab was hidden', async () => {
    const m = await mount([train('TS-01', 1, 'departing', 160)]);
    const ride = watch(m);
    ride.frames(100);
    // A hidden tab draws nothing, but its messages go on, and React with them.
    act(() => m.store.receive(makeSnapshot(2, { trains: [] })));
    act(() => m.store.receive(makeSnapshot(3, { trains: [train('TS-01', 1, 'boarding')] })));
    act(() => vi.advanceTimersByTime(20_000));
    ride.frames(4000);
    expect(ride.seen).toMatchObject({ rollsIn: [], rollsOut: [], waits: [], opened: 1 });
  });

  it.each([
    ['reduced motion', false],
    ['a pause on that message', true],
  ])('%s', async (_case, paused) => {
    reduced = !paused;
    const m = await mount([train('TS-01', 1, 'arriving', 157.5)]);
    const ride = watch(m);
    ride.frames(1000);
    const stops = makeSnapshot(2, { trains: [train('TS-01', 1, 'doors_open')] });
    act(() => m.store.receive({ ...stops, clock: { ...stops.clock, paused } }));
    ride.frames(3000);
    expect(ride.seen).toMatchObject({ rollsIn: [], rollsOut: [], waits: [], opened: 1 });
  });
});
