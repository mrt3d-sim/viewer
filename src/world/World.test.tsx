import { act } from '@testing-library/react';
import { BufferGeometry, Group, NoBlending, WebGLCubeRenderTarget, type Material, type Mesh } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import type { Snapshot } from '../contracts/types';
import { buildingNames, otherNames, storedSwitch } from '../hud/stored';
import { I18nProvider } from '../i18n/I18nProvider';
import { setOutdoors, setShellView, type ShellView } from '../scene/cutaway';
import { roadOver } from '../scene/Ground';
import { STREET_Y } from '../scene/layout';
import { mountScene, type TestRoot } from '../scene/testRoot';
import { createStationStore } from '../state/store';
import { StoreProvider } from '../state/StoreProvider';
import { makeSnapshot } from '../state/testMessages';
import { LABELS, type Label } from './labelPlaces';
import { shopUniforms } from './shopWindows';
import { PIECES, World, type WorldProps } from './World';

vi.mock('../scene/warmUp', async (original) => ({
  ...(await original<typeof import('../scene/warmUp')>()),
  nextFrame: () => Promise.resolve(void asked.frames++),
  startPrograms() {},
  programsReady: () => Promise.resolve(),
}));
vi.mock('./streetObjects', () => ({
  lampLevel: () => 0,
  createStreetObjects: () =>
    asked.fails
      ? Promise.reject(new Error('a shape cannot be made'))
      : Promise.resolve({
          group: new Group(),
          setOpacity() {},
          update: (_: string, seconds: number | null) => void Object.assign(asked, { seconds }),
          dispose: asked.dispose,
        }),
}));
vi.mock('./people', () => ({ people: () => Promise.resolve(Object.assign(walkers, { group: Object.assign(new Group(), { name: 'people' }) })) }));
vi.mock('./traffic', () => ({ traffic: (...given: unknown[]) => Promise.resolve(Object.assign(drivers, { given, group: Object.assign(new Group(), { name: 'traffic' }) })) }));
const asked = vi.hoisted(() => ({ names: [] as string[], seconds: null as number | null, open: false, cars: false, frames: 0, fails: false, dispose: vi.fn() }));
const drivers = vi.hoisted(() => ({
  given: [] as unknown[],
  setOpacity: vi.fn(),
  move: vi.fn((_: number | null, _camera: unknown, open: boolean): boolean => {
    asked.open = open;
    return asked.cars;
  }),
  finest: vi.fn((root: unknown) => ({ group: root, dispose: vi.fn() })),
  show: vi.fn(),
  dispose: vi.fn(),
}));
const walkers = vi.hoisted(() => ({ busy: false, setOpacity: vi.fn(), move: vi.fn(), dispose: vi.fn() }));
vi.mock('./labelPlaces', async (original) => ({
  ...(await original<typeof import('./labelPlaces')>()),
  placeLabels(labels: readonly Label[]) {
    asked.names = labels.map((l) => l.name);
    return [];
  },
}));

const STAND_INS = ['SHELL-road', 'SHELL-pavement', 'SHELL-plinths', 'SHELL-canopies', 'SHELL-entrance-B', 'SHELL-entrance-A'];

let root: TestRoot | undefined;
afterEach(() => {
  root?.unmount();
  root = undefined;
  expect(roadOver.value, 'the ground has its light back once the streets are gone').toBe(false);
  asked.fails = false;
  vi.restoreAllMocks();
  buildingNames.set(true);
  otherNames.set(false);
  delete document.documentElement.dataset['motion'];
  setShellView('solid');
  setOutdoors(false);
});

const ready = vi.fn();
const model = new Group();
/** The loading screen lies over it. */
const cover = storedSwitch('cover', false);
const Streets = (props: Omit<WorldProps, 'covered'>) => <World covered={cover.use()} {...props} />;
async function mountWorld(onShow: (on: boolean) => void = () => {}, { bare = false, covered = false, station = true, crowd = null as WorldProps['crowd'], vehicles = null as WorldProps['vehicles'], onMissing = (): void => expect.unreachable('the streets are missing') } = {}): Promise<void> {
  ready.mockClear();
  asked.frames = 0;
  cover.set(covered);
  model.clear();
  model.visible = true;
  const addModel = (): void => void model.add(...['station', ...STAND_INS].map((name) => Object.assign(new Group(), { name })));
  if (station) addModel();
  else come = addModel;
  root = await mountScene(
    <StoreProvider store={(store = createStationStore())}>
      <primitive object={model} />
      <group name="sky" />
      <I18nProvider>
        <Streets light bare={bare} crowd={crowd} vehicles={vehicles} onPiece={(done) => pieces.push(done)} onReady={ready} onShow={onShow} onMissing={onMissing} />
      </I18nProvider>
    </StoreProvider>,
    [0, 30, 30],
    [0, 0, 0],
  );
}
let store: ReturnType<typeof createStationStore>;
const crowd = { 'crowd-office': [new Group(), new Group(), new Group()] } as unknown as WorldProps['crowd'];
const vehicles: WorldProps['vehicles'] = { finest: null, others: [new Group(), new Group()] };
/** The streets with people and cars. */
async function mountRoad(more: Partial<Parameters<typeof mountWorld>[1]> = {}): Promise<void> {
  await mountWorld(undefined, { crowd, vehicles, ...more });
  await vi.waitFor(() => {
    drawn('street', true);
    for (const name of ['people', 'traffic']) expect(root!.state.scene.getObjectByName(name), name).toBeDefined();
  }, { timeout: 5000, interval: 5 });
}
/** The station of a mount without it comes. */
let come: () => void;
const pieces: number[] = [];

/** What is drawn in the next frame: the streets, and how many of the parts of the model that stand in for them. */
function drawn(view: ShellView, outdoors: boolean): [streets: boolean, standIns: number] {
  setShellView(view);
  setOutdoors(outdoors);
  root!.state.advance(0);
  const { scene } = root!.state;
  const standIns = STAND_INS.filter((name) => scene.getObjectByName(name)?.visible).length;
  expect(roadOver.value, 'the ground goes without light only while the road stands in for that of the model').toBe(model.children.length > 0 && standIns === 0);
  return [scene.getObjectByName('world')?.visible ?? false, standIns];
}

it('one street at a time: the streets wherever people see the outdoors, the one of the model elsewhere and until they are there', async () => {
  const shown: boolean[] = [];
  await mountWorld((on) => shown.push(on));
  expect(drawn('street', true), 'before they are made').toEqual([false, STAND_INS.length]);
  await vi.waitFor(() => expect(drawn('street', true), 'coming in').toEqual([true, STAND_INS.length]), { timeout: 5000, interval: 5 });
  await vi.waitFor(() => expect(drawn('street', true), 'on the pavement').toEqual([true, 0]), { timeout: 5000 });
  expect(drawn('solid', true), 'on the stairs of an entrance').toEqual([true, 0]);
  expect(drawn('solid', false), 'in the hall').toEqual([false, STAND_INS.length]);
  expect(drawn('solid', true), 'back on the stairs').toEqual([true, 0]);
  expect(drawn('all', false), 'in the cutaway').toEqual([false, STAND_INS.length]);
  expect(shown).toEqual([true, false, true, false]);
});

it('stands whole in the first picture when it was ready before the streets were in view', async () => {
  await mountWorld();
  expect(drawn('platform', false)).toEqual([false, STAND_INS.length]);
  await vi.waitFor(() => expect(ready).toHaveBeenCalledTimes(1), { timeout: 5000, interval: 5 });
  expect(drawn('platform', false)).toEqual([false, STAND_INS.length]);
  expect(drawn('street', true)).toEqual([true, 0]);
});

it('is drawn once under the loading screen, to be on the graphics chip, and rests until the station stands: the pictures from there on are the first ones people see', async () => {
  await mountWorld(undefined, { covered: true, station: false });
  await vi.waitFor(() => expect(drawn('street', true)).toEqual([true, 0]), { timeout: 5000, interval: 5 });
  expect(drawn('street', true), 'at rest').toEqual([false, 0]);
  model.visible = false;
  come();
  expect(drawn('street', true), 'the station waits for its programs: nor the street of the model').toEqual([false, 0]);
  model.visible = true;
  expect(drawn('platform', false), 'the warm-up goes through the floors').toEqual([false, STAND_INS.length]);
  expect(drawn('street', true), 'before the loading screen goes').toEqual([true, 0]);
  expect(drawn('street', true)).toEqual([true, 0]);
  act(() => cover.set(false));
  expect(drawn('street', true)).toEqual([true, 0]);
});

it('makes one piece a frame, and several under the loading screen: a slow graphics chip needs long for a frame', async () => {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(60_000);
  for (const [covered, frames] of [[true, 1], [false, 4]] as const) {
    await mountWorld(undefined, { covered });
    await vi.waitFor(() => expect(ready).toHaveBeenCalled(), { timeout: 5000, interval: 5 });
    expect(asked.frames).toBe(frames);
    root!.unmount();
  }
  clock.mockRestore();
});

it('says at once when a shape cannot be made', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  asked.fails = true;
  const onMissing = vi.fn();
  await mountWorld(undefined, { covered: true, onMissing });
  await vi.waitFor(() => expect(onMissing).toHaveBeenCalledTimes(1), { timeout: 5000, interval: 5 });
  expect(ready).not.toHaveBeenCalled();
});

it('once they stand whole, the tall panes get their picture of them, but only from the street, whose light they have there', async () => {
  const { streetPicture, streetSeen } = shopUniforms;
  document.documentElement.dataset['motion'] = 'less';
  await mountWorld(undefined, { covered: true });
  const { camera, gl } = root!.state;
  const [high, inPicture] = [camera.position.y, new Set<string>()];
  gl.render = (scene) => scene.traverseVisible((o) => void inPicture.add(o.name));
  const picture = (): boolean => {
    for (let i = 0; i < 7; i++) drawn('street', true);
    return streetPicture.value !== null;
  };
  const long = (): boolean[] => root!.state.scene.getObjectsByProperty('name', 'landmarks').map((o) => 'TALL_PANES' in (o as Mesh<BufferGeometry, Material>).material.defines!);
  await vi.waitFor(() => expect(drawn('street', true)).toEqual([true, 0]), { timeout: 5000, interval: 5 });
  expect(picture(), 'under the loading screen').toBe(false);
  expect(long(), 'the first picture does not wait for their program').toEqual([false, false]);
  act(() => cover.set(false));
  await vi.waitFor(() => expect(long(), 'they take the place of the strips with dark glass').toEqual([false, true]));
  camera.position.y = STREET_Y - 1;
  expect(picture(), 'in the passage of an entrance').toBe(false);
  camera.position.y = high;
  expect(picture()).toBe(true);
  expect(streetSeen.value, 'at once with less motion').toBe(1);
  expect([...inPicture]).toEqual(expect.arrayContaining(['ground', 'landmarks']));
  const free = vi.spyOn(WebGLCubeRenderTarget.prototype, 'dispose');
  root!.unmount();
  await vi.waitFor(() => expect(free).toHaveBeenCalledTimes(1));
  expect(streetPicture.value).toBeNull();
});

it('gives back what it made', async () => {
  await mountWorld();
  await vi.waitFor(() => expect(ready).toHaveBeenCalled(), { timeout: 5000, interval: 5 });
  const free = vi.spyOn(BufferGeometry.prototype, 'dispose');
  asked.dispose.mockClear();
  root!.unmount();
  await vi.waitFor(() => expect(asked.dispose).toHaveBeenCalledTimes(1));
  expect(free).toHaveBeenCalled();
});

it('counts the pieces it makes for the bar of the loading screen, up to one', async () => {
  pieces.length = 0;
  await mountWorld();
  await vi.waitFor(() => expect(ready).toHaveBeenCalled(), { timeout: 5000, interval: 5 });
  expect(pieces).toEqual([...pieces].sort((a, b) => a - b));
  // Without the street objects, which are made elsewhere: src/world/streetObjects.test.ts has the whole count.
  expect(pieces).toEqual([1, 2, 3, 4].map((n) => n / PIECES));
});

it('tells the water and the vehicles the seconds since the page was opened, after an hour too; with less motion none', async () => {
  await mountRoad();
  await vi.waitFor(() => expect(drawn('street', true)[0]).toBe(true), { timeout: 5000, interval: 5 });
  const clock = vi.spyOn(performance, 'now').mockReturnValue(3_605_000);
  drawn('street', true);
  clock.mockRestore();
  expect([asked.seconds, drivers.move.mock.lastCall![0]]).toEqual([3605, 3605]);
  root!.unmount();
  document.documentElement.dataset['motion'] = 'less';
  await mountRoad();
  drawn('street', true);
  expect([asked.seconds, drivers.move.mock.lastCall![0]]).toEqual([null, null]);
});

it('people come once the figures of the station are there; cars wait until the last of them has gone, and go before they come', async () => {
  const clock = (sim_time: string, day_type: Snapshot['clock']['day_type'], seq: number): void =>
    void store.receive(makeSnapshot(seq, { sim_time, clock: { ...makeSnapshot().clock, mode: 'simulated', day_type } }));
  await mountRoad();
  clock('09:59:00', 'weekend_holiday', 100);
  Object.assign(walkers, { busy: true });
  drawn('street', true);
  expect(asked.open, 'the road is closed').toBe(false);
  clock('10:00:01', 'weekend_holiday', 101);
  drawn('street', true);
  expect(asked.open, 'it is ten and somebody is still there').toBe(false);
  Object.assign(walkers, { busy: false });
  drawn('street', true);
  expect(asked.open, 'all have gone').toBe(true);
  Object.assign(asked, { cars: true });
  drawn('street', true);
  expect(walkers.move, 'they know that a car is on the road').toHaveBeenLastCalledWith(expect.any(Number), expect.objectContaining({ closed: false }), true, root!.state.camera);
  root!.unmount();
  root = undefined;
  await vi.waitFor(() => expect([walkers.dispose, drivers.dispose].map(({ mock }) => mock.calls.length)).toEqual([1, 1]));
});

it('the road stays empty without models of vehicles; the finest ones join those that drive already, and go with them', async () => {
  await mountWorld(undefined, { crowd });
  await vi.waitFor(() => {
    drawn('street', true);
    expect(root!.state.scene.getObjectByName('people')).toBeDefined();
  }, { timeout: 5000, interval: 5 });
  expect(root!.state.scene.getObjectByName('traffic')).toBeUndefined();
  root!.unmount();
  const finest = new Group();
  for (const one of [drivers.show, drivers.setOpacity]) one.mockClear();
  await mountRoad({ vehicles: { ...vehicles!, finest } });
  expect(drivers.given[0]).toBe(vehicles!.others);
  expect(drivers.setOpacity.mock.calls[0]![0], 'they come in softly').toBeLessThan(0.2);
  await vi.waitFor(() => {
    drawn('street', true);
    expect(drivers.setOpacity).toHaveBeenLastCalledWith(1);
  }, { timeout: 5000, interval: 20 });
  await vi.waitFor(() => expect(drivers.show).toHaveBeenCalledWith(drivers.finest.mock.results[0]!.value), { timeout: 5000, interval: 5 });
  expect(drivers.finest).toHaveBeenCalledExactlyOnceWith(finest);
  root!.unmount();
  root = undefined;
  expect(drivers.show).toHaveBeenLastCalledWith(null);
});

it('on the way from a recording to real time the road stays as it was until the station answers', async () => {
  await mountRoad();
  store.receive(makeSnapshot(100, { sim_time: '07:30:00', clock: { ...makeSnapshot().clock, mode: 'recording', day_type: 'weekend_holiday' } }));
  await vi.waitFor(() => expect(drawn('street', true)[0]).toBe(true), { timeout: 5000, interval: 5 });
  expect(asked.open).toBe(false);
  store.restart(null);
  drawn('street', true);
  expect(asked.open, 'nothing is known of real time yet').toBe(false);
  store.receive(makeSnapshot(101, { sim_time: '12:00:00', clock: { ...makeSnapshot().clock, mode: 'realtime', day_type: 'weekday' } }));
  drawn('street', true);
  expect(asked.open).toBe(true);
});

it('once whole, roads and buildings end in the sky and are no longer mixed with what is behind them', async () => {
  await mountWorld();
  await vi.waitFor(() => expect(drawn('street', true)).toEqual([true, 0]), { timeout: 5000 });
  const meshes = root!.state.scene.getObjectByName('world')!.getObjectsByProperty('isMesh', true) as Mesh<BufferGeometry, Material>[];
  // The plane comes from afar, out of the haze, and is always mixed with it.
  const ending = meshes.filter(({ material, parent }) => parent?.name !== 'flyers' && material.customProgramCacheKey().includes('ends in the sky'));
  expect(ending.map((mesh) => mesh.material.blending), 'the ground, the houses and the strips with tall panes').toEqual([NoBlending, NoBlending, NoBlending]);
  expect(ending.map((mesh) => [mesh.castShadow, mesh.receiveShadow]), 'the buildings throw a shadow, and everything takes one').toEqual([[false, true], [true, true], [true, true]]);
});

it('names the seven best known from the start; the others have a switch of their own', async () => {
  const known = ['Plaza Indonesia', 'Grand Hyatt Jakarta', 'Wisma Nusantara', 'Pullman Jakarta', 'Plaza Bank Index', 'Monumen Selamat Datang', 'Halte Bundaran HI'];
  const all = LABELS.map((l) => l.name);
  const named = (): string[] => {
    asked.names = [];
    drawn('street', true);
    return asked.names;
  };
  await mountWorld();
  await vi.waitFor(() => expect(named()).toEqual(known), { timeout: 5000, interval: 5 });
  act(() => otherNames.set(true));
  expect(named()).toEqual(all);
  act(() => buildingNames.set(false));
  expect(named()).toEqual(all.filter((name) => !known.includes(name)));
  act(() => otherNames.set(false));
  expect(named()).toEqual([]);
});

it('names nothing in the shot at the roundabout', async () => {
  const shown = vi.fn();
  await mountWorld(shown, { bare: true });
  await vi.waitFor(() => expect(drawn('street', true)[0]).toBe(true), { timeout: 5000, interval: 5 });
  asked.names = [];
  drawn('street', true);
  expect(asked.names).toEqual([]);
});

it('birds and plane come after the loading screen, and not for people who ask for less motion', async () => {
  const flyers = () => root!.state.scene.getObjectByName('flyers');
  await mountWorld(undefined, { covered: true });
  await vi.waitFor(() => expect(ready).toHaveBeenCalled(), { timeout: 5000, interval: 5 });
  await act(() => new Promise((done) => setTimeout(done, 300)));
  expect(flyers(), 'under the loading screen').toBeUndefined();
  act(() => cover.set(false));
  await vi.waitFor(() => (drawn('street', true), expect(flyers()?.visible).toBe(true)), { timeout: 5000, interval: 5 });
  root!.unmount();
  document.documentElement.dataset['motion'] = 'less';
  await mountWorld();
  await vi.waitFor(() => (drawn('street', true), expect(flyers()).toBeDefined()), { timeout: 5000, interval: 5 });
  drawn('street', true);
  expect(flyers()!.visible).toBe(false);
});
