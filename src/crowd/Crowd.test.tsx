import { act } from '@testing-library/react';
import { BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, ShaderLib, Vector3, type Material, type Object3D, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CROWD_IDS, CROWD_LODS, type CrowdId } from '../assets/manifest';
import { setOutdoors, setShellView } from '../scene/cutaway';
import { inRect, PLATFORM_Y, SECURITY_CHECKS, SECURITY_RECTS, WHEELCHAIRS } from '../scene/layout';
import { mountScene, type TestRoot } from '../scene/testRoot';
import { COME_MS } from '../scene/warmUp';
import { createSelectionStore } from '../selection/selection';
import { SelectionProvider } from '../selection/SelectionProvider';
import { createStationStore, type StationStore } from '../state/store';
import { StoreProvider } from '../state/StoreProvider';
import { makeSnapshot } from '../state/testMessages';
import { Crowd } from './Crowd';
import { CHANGE_MS, CROWD_MAX, platformCrowd } from './crowdMath';
import { IN_ROW, standing as places } from './standing';

const programs = vi.hoisted(() => ({ ready: () => {} }));
vi.mock('../scene/warmUp', async (original) => ({
  ...(await original<object>()),
  startPrograms() {},
  programsReady: () => new Promise<void>((resolve) => (programs.ready = resolve)),
}));

const own = new MeshStandardMaterial();
const figures = Object.fromEntries(CROWD_IDS.map((id) => [id, CROWD_LODS.map(() => new Group().add(new Mesh(new BoxGeometry(), own)))])) as unknown as Record<CrowdId, Object3D[]>;

let root: TestRoot | undefined;
let clock: { mockReturnValue(ms: number): unknown };
beforeEach(() => void (clock = vi.spyOn(performance, 'now').mockReturnValue(1000)));
afterEach(() => {
  root?.unmount();
  places[1] = IN_ROW;
  delete document.documentElement.dataset['motion'];
  vi.restoreAllMocks();
});

const crowd = (covered: boolean, store: StationStore, now = figures): ReactNode => (
  <StoreProvider store={store}>
    <SelectionProvider store={createSelectionStore()}>
      <Crowd figures={now} covered={covered} />
    </SelectionProvider>
  </StoreProvider>
);
async function mountCrowd(covered: boolean, store = createStationStore()): Promise<void> {
  root = await mountScene(crowd(covered, store), [0, 2, 10], [0, 0, 0]);
}
/** Whether the people are drawn at `ms`, how strongly, and whether with materials of their own. */
async function at(ms: number): Promise<[shown: boolean, opacity: number, own: boolean]> {
  clock.mockReturnValue(ms);
  await act(async () => void root!.state.advance(0));
  const crowd = root!.state.scene.getObjectByName('crowd')!;
  const material = (crowd.getObjectsByProperty('isInstancedMesh', true) as InstancedMesh[]).find((m) => m.castShadow)!.material as MeshStandardMaterial;
  return [crowd.visible, material.opacity, material === own];
}

it('people who come after the first picture come in softly, and then stand there with their own materials', async () => {
  await mountCrowd(false);
  expect(await at(1000), 'the shaders are not ready').toEqual([false, 0, false]);
  await act(async () => programs.ready());
  expect(await at(1300)).toEqual([true, 0.5, false]);
  const free = vi.spyOn(MeshStandardMaterial.prototype, 'dispose');
  await at(1700);
  expect(await at(1700)).toEqual([true, 1, true]);
  expect(own.transparent).toBe(false);
  expect(free, 'every copy is given back').toHaveBeenCalledTimes(CROWD_IDS.length * CROWD_LODS.length);
});

it('the guard comes in with them, and none of his materials goes, not even when another figure gets its fine model: his shaders would go with the last', async () => {
  const store = createStationStore();
  await mountCrowd(false, store);
  const clothes = (): MeshStandardMaterial[] =>
    (root!.state.scene.getObjectByName('crowd-concourse')!.getObjectsByProperty('renderOrder', -1) as InstancedMesh[]).map((mesh) => mesh.material as MeshStandardMaterial);
  const gone = vi.fn();
  for (const material of clothes()) material.addEventListener('dispose', gone);
  await act(async () => programs.ready());
  await at(1300);
  expect(clothes().map(({ opacity }) => opacity)).toEqual([0.5, 0.5, 0.5]);
  await at(1700);
  expect(gone, 'he stands there').not.toHaveBeenCalled();
  root!.render(crowd(false, store, { ...figures, 'crowd-elder': [...figures['crowd-elder']] }));
  await at(1700);
  expect(gone, 'another figure has its fine model').not.toHaveBeenCalled();
  expect(clothes().map(({ opacity }) => opacity)).toEqual([1, 1, 1]);
});

it('nobody comes in softly under the loading screen, or with less motion', async () => {
  await mountCrowd(true);
  expect(await at(1000)).toEqual([true, 1, true]);
  root!.unmount();
  document.documentElement.dataset['motion'] = 'less';
  await mountCrowd(false);
  expect(await at(1000)).toEqual([true, 1, true]);
});

it('on the street they stand in the shade of the houses, in the station the map is too coarse for a face', async () => {
  await mountCrowd(true);
  const takes = async (outdoors: boolean): Promise<Set<boolean>> => {
    setOutdoors(outdoors);
    await at(1000);
    return new Set((root!.state.scene.getObjectByName('crowd')!.getObjectsByProperty('isInstancedMesh', true) as InstancedMesh[]).filter((mesh) => mesh.castShadow).map((mesh) => mesh.receiveShadow));
  };
  expect(await takes(true)).toEqual(new Set([true]));
  expect(await takes(false)).toEqual(new Set([false]));
});

it('who walks by has nobody filled in anew who keeps their model, or every map of the sun would be drawn again', async () => {
  await mountCrowd(true);
  const filled = async (x: number, y: number, z: number): Promise<number[]> => {
    root!.state.camera.position.set(x, y, z);
    await at(1000);
    return (root!.state.scene.getObjectByName('crowd')!.getObjectsByProperty('isInstancedMesh', true) as InstancedMesh[]).map(({ instanceMatrix }) => instanceMatrix.version);
  };
  const far = await filled(0, 300, 0);
  expect(await filled(5, 300, 0)).toEqual(far);
  const near = await filled(-172, 19.6, -22);
  expect(near).not.toEqual(far);
  expect(await filled(5, 300, 0)).not.toEqual(near);
});

describe('a platform whose count changes', () => {
  let seq = 0;
  const count = (waiting: number, sim_time = '07:00:00'): ReturnType<typeof makeSnapshot> =>
    makeSnapshot(++seq, { sim_time, platforms: [{ track: 1, occupancy: 0, crowd_level: 'normal', waiting, next_departure: '07:30:00' }] });
  const both = (...waiting: number[]): ReturnType<typeof makeSnapshot> =>
    makeSnapshot(++seq, { platforms: ([1, 2] as const).map((track, i) => ({ track, occupancy: 0, crowd_level: 'normal', waiting: waiting[i]!, next_departure: '07:30:00' })) });
  const drawnWith = (which: (material: MeshStandardMaterial) => boolean): InstancedMesh[] =>
    (root!.state.scene.getObjectByName('crowd-1')!.getObjectsByProperty('isInstancedMesh', true) as InstancedMesh[]).filter((mesh) => which(mesh.material as MeshStandardMaterial));
  /** How many stand there at `ms`, how many come or go, how strongly one sees these, and whether they have a shadow. */
  async function standing(ms: number): Promise<[stay: number, others: number, there?: number, shadow?: boolean]> {
    await at(ms);
    const soft = drawnWith((material) => material.forceSinglePass);
    const [stay, others] = [drawnWith((material) => material === own), soft].map((list) => list.reduce((n, mesh) => n + (mesh.visible ? mesh.count : 0), 0)) as [number, number];
    return others === 0 ? [stay, 0] : [stay, others, (soft[0]!.material as MeshStandardMaterial).opacity, soft[0]!.castShadow];
  }

  it('lets those who come later come in softly, with see-through copies that stay, and the others stand', async () => {
    const store = createStationStore();
    store.receive(count(10));
    await mountCrowd(true, store);
    expect(await standing(1000), 'the first picture').toEqual([10, 0]);
    store.receive(count(12));
    expect(await standing(1000), 'the shaders are not ready').toEqual([12, 0]);
    await act(async () => programs.ready());
    const free = vi.spyOn(MeshStandardMaterial.prototype, 'dispose');
    store.receive(count(15));
    expect(await standing(1000 + COME_MS)).toEqual([12, 3, 0, false]);
    expect(await standing(1000 + COME_MS + CHANGE_MS / 2)).toEqual([12, 3, 0.5, true]);
    expect(await standing(1000 + COME_MS + CHANGE_MS)).toEqual([15, 0]);
    store.receive(count(11));
    expect(await standing(3000)).toEqual([11, 4, 1, true]);
    expect(await standing(3000 + (CHANGE_MS * 3) / 4)).toEqual([11, 4, 0.25, false]);
    expect(await standing(3000 + CHANGE_MS)).toEqual([11, 0]);
    // A figure gets its fine model.
    root!.render(crowd(true, store, { ...figures, 'crowd-elder': [...figures['crowd-elder']] }));
    await standing(5000);
    expect(free, 'three would build their shader again').not.toHaveBeenCalled();
  });

  it.each([['on the platform', 3, 1], ['on the track', -9, -1]])('draws those who come on the right side of the glass of the screen doors, seen from %s', async (_, z, order) => {
    const store = createStationStore();
    store.receive(count(10));
    await mountCrowd(true, store);
    await act(async () => programs.ready());
    await standing(5000);
    root!.state.camera.position.z = z;
    store.receive(count(15));
    await standing(5000);
    expect(drawnWith((material) => material.forceSinglePass).every((mesh) => mesh.renderOrder === order)).toBe(true);
  });

  it('gives each platform its own strength, a ring only to those who stand there, also when a fine model comes, and the copies back at the end', async () => {
    const meshes = (track: number): InstancedMesh[] => root!.state.scene.getObjectByName(`crowd-${track}`)!.getObjectsByProperty('isInstancedMesh', true) as InstancedMesh[];
    const copyOf = (track: number): MeshStandardMaterial => meshes(track).map((mesh) => mesh.material as MeshStandardMaterial).find((material) => material.forceSinglePass)!;
    /** A ring in the colour of the crowd level and its dark rim. */
    const rings = (): number[] => meshes(1).filter((mesh) => mesh.geometry.type === 'RingGeometry').map((mesh) => mesh.count);
    const store = createStationStore();
    store.receive(both(10, 20));
    await mountCrowd(true, store);
    await act(async () => programs.ready());
    await standing(5000);
    store.receive(both(15, 16));
    await standing(5000);
    await standing(5000 + CHANGE_MS / 4);
    expect([1, 2].map((track) => copyOf(track).opacity), 'they come to one and leave the other').toEqual([0.25, 0.75]);
    expect(rings()).toEqual([10, 10]);
    root!.render(crowd(true, store, { ...figures, 'crowd-elder': [...figures['crowd-elder']] }));
    await standing(5000 + CHANGE_MS / 2);
    expect(rings(), 'a figure got its fine model').toEqual([10, 10]);
    await standing(5000 + CHANGE_MS);
    expect(rings()).toEqual([15, 15]);
    const copies = [copyOf(1), copyOf(2)];
    const free = vi.spyOn(MeshStandardMaterial.prototype, 'dispose');
    root!.unmount();
    for (const copy of copies) expect(free.mock.contexts).toContain(copy);
  });

  it('everybody has the dark under the shoes, and it comes and goes with them', async () => {
    const store = createStationStore();
    store.receive(count(10));
    await mountCrowd(true, store);
    const dark = (): number[] => {
      const shades = root!.state.scene.getObjectByName('crowd-1')!.getObjectByName('shades') as InstancedMesh;
      return Array.from({ length: shades.count }, (_, i) => 1 - shades.geometry.getAttribute('more').getW(i));
    };
    const { material } = root!.state.scene.getObjectByName('crowd-1')!.getObjectByName('shades') as InstancedMesh;
    const shader = { uniforms: {}, vertexShader: ShaderLib.shadow.vertexShader, fragmentShader: ShaderLib.shadow.fragmentShader } as WebGLProgramParametersWithUniforms;
    (material as Material).onBeforeCompile(shader, {} as WebGLRenderer);
    expect(shader.uniforms['sunny']!.value, 'the shadow itself is in the maps').toBe(false);
    await act(async () => programs.ready());
    await at(5000);
    expect(dark()).toEqual(new Array(10).fill(1));
    store.receive(count(12));
    await at(6000);
    await at(6000 + CHANGE_MS / 4);
    expect(dark()).toEqual([...new Array(10).fill(1), 0.25, 0.25]);
    await at(6000 + CHANGE_MS);
    expect(dark()).toEqual(new Array(12).fill(1));
  });

  it('nobody stands in anybody: on two platforms as full as can be, beside a wheelchair, and while some come and others go', async () => {
    const matrix = new Matrix4();
    const at3 = new Vector3();
    /** The middle of everybody drawn on the platform, whatever list he comes from. */
    const people = (): Vector3[] => [
      ...WHEELCHAIRS.map(({ position }) => new Vector3(...position)),
      ...(root!.state.scene.getObjectByName('crowd')!.getObjectsByProperty('isInstancedMesh', true) as InstancedMesh[])
        .filter((mesh) => mesh.visible && mesh.name !== 'shades' && mesh.geometry.type !== 'RingGeometry')
        .flatMap((mesh) => Array.from({ length: mesh.count }, (_, i) => (mesh.getMatrixAt(i, matrix), at3.setFromMatrixPosition(matrix).clone()))),
    ].filter(({ y }) => y === PLATFORM_Y);
    const least = (all: Vector3[]): number => Math.sqrt(all.reduce((nearest, a, i) => all.slice(0, i).reduce((d, b) => Math.min(d, a.distanceToSquared(b)), nearest), Infinity));
    const store = createStationStore();
    store.receive(both(CROWD_MAX, CROWD_MAX));
    await mountCrowd(true, store);
    await act(async () => programs.ready());
    await at(5000);
    expect(people()).toHaveLength(2 + 2 * CROWD_MAX);
    expect(least(people())).toBeGreaterThan(0.45);
    // Forty leave track 1 and then as many come back, while others leave track 2; in the middle of it all of them are drawn.
    for (const [ms, counts, during, after] of [
      [6000, [CROWD_MAX - 40, CROWD_MAX], 2 * CROWD_MAX, 2 * CROWD_MAX - 40],
      [7000, [CROWD_MAX, CROWD_MAX - 60], 2 * CROWD_MAX, 2 * CROWD_MAX - 60],
    ] as const) {
      store.receive(both(...counts));
      await at(ms);
      await at(ms + CHANGE_MS / 2);
      expect(people()).toHaveLength(2 + during);
      expect(least(people()), 'those who come or go').toBeGreaterThan(0.45);
      await at(ms + CHANGE_MS);
      expect(people()).toHaveLength(2 + after);
      expect(least(people())).toBeGreaterThan(0.45);
    }
  });

  it('while people come and go on foot, those stand there whose places the list has, with their rings; and the soft change goes on from there', async () => {
    const store = createStationStore();
    store.receive(count(10));
    await mountCrowd(true, store);
    await act(async () => programs.ready());
    await standing(5000);
    const matrix = new Matrix4();
    const spots = (which: (mesh: InstancedMesh) => boolean): string[] =>
      drawnWith(() => true)
        .filter(which)
        .flatMap((mesh) => Array.from({ length: mesh.count }, (_, i) => (mesh.getMatrixAt(i, matrix), new Vector3().setFromMatrixPosition(matrix))))
        .map(({ x, z }) => `${x.toFixed(2)} ${z.toFixed(2)}`)
        .sort();
    const { slots } = platformCrowd(1);
    const at = (...list: number[]): string[] => list.map((place) => `${slots[place * 2]!.toFixed(2)} ${slots[place * 2 + 1]!.toFixed(2)}`).sort();
    const people = (mesh: InstancedMesh): boolean => mesh.castShadow && mesh.visible;
    const rings = (mesh: InstancedMesh): boolean => mesh.geometry.type === 'RingGeometry';
    const order = [7, 3, 12, ...IN_ROW.order.filter((place) => ![7, 3, 12].includes(place))];
    places[1] = { order, many: 3 };
    expect(await standing(5000), 'at once').toEqual([3, 0]);
    expect(spots(people)).toEqual(at(7, 3, 12));
    expect(spots(rings)).toEqual(at(7, 3, 12, 7, 3, 12));
    expect(spots(({ name }) => name === 'shades')).toEqual(at(7, 3, 12));
    // The next two places are taken by others, whom `walking.ts` draws.
    places[1] = { order, many: 3, others: 2 };
    await standing(5000);
    expect(spots(people)).toEqual(at(7, 3, 12));
    expect(spots(rings)).toEqual(at(7, 3, 12, 0, 1, 7, 3, 12, 0, 1));
    // One goes and another one comes: as many as before.
    places[1] = { order: [7, 20, 3, ...order.filter((place) => ![7, 3, 20].includes(place))], many: 3 };
    await standing(5000);
    expect(spots(people)).toEqual(at(7, 20, 3));
    store.receive(count(5));
    places[1] = { ...places[1], many: null };
    expect(await standing(6000)).toEqual([3, 2, 0, false]);
    expect(await standing(6000 + CHANGE_MS)).toEqual([5, 0]);
    expect(spots(people)).toEqual(at(...places[1].order.slice(0, 5)));
  });

  it('has other people at once after a jump in time, and with less motion', async () => {
    const store = createStationStore();
    store.receive(count(10));
    await mountCrowd(true, store);
    await act(async () => programs.ready());
    await standing(5000);
    store.receive(count(80, '08:30:00'));
    expect(await standing(5000), 'forward').toEqual([80, 0]);
    store.receive(count(20, '08:29:00'));
    expect(await standing(5000), 'back by a minute').toEqual([20, 0]);
    root!.unmount();
    document.documentElement.dataset['motion'] = 'less';
    await mountCrowd(true, store);
    await act(async () => programs.ready());
    await standing(9000);
    store.receive(count(24, '08:29:01'));
    expect(await standing(9000), 'less motion').toEqual([24, 0]);
  });
});

it('at each security check stand a guard in clothes of his own and one who waits for a bag, and nobody while the station is closed', async () => {
  const store = createStationStore();
  store.receive(makeSnapshot(1));
  await mountCrowd(true, store);
  const matrix = new Matrix4();
  const atChecks = (): { at: Vector3; tall: number; dark: boolean }[] =>
    (root!.state.scene.getObjectByName('crowd-concourse')!.getObjectsByProperty('isInstancedMesh', true) as InstancedMesh[])
      .filter(({ name }) => name !== 'shades')
      .flatMap((mesh) => Array.from({ length: mesh.count }, (_, i) => (mesh.getMatrixAt(i, matrix), { at: new Vector3().setFromMatrixPosition(matrix), tall: matrix.getMaxScaleOnAxis(), dark: mesh.material !== own })))
      .filter(({ at }) => SECURITY_RECTS.some((r) => inRect(r, at.x, at.z)));
  await at(1000);
  expect(atChecks()).toHaveLength(4);
  const guards = SECURITY_CHECKS.map(({ people }) => people.find((p) => p.figure === 'guard')!.position);
  expect(atChecks().filter(({ dark }) => dark).map(({ at }) => at.toArray().map((v) => +v.toFixed(3)))).toEqual(guards.map((p) => p.map((v) => +v.toFixed(3))));
  // His clothes end at heights measured on the figure as it was made.
  for (const { tall } of atChecks().filter(({ dark }) => dark)) expect(tall).toBeCloseTo(1, 6);
  store.receive(makeSnapshot(2, { platforms: [{ track: 1, occupancy: 0, crowd_level: 'normal', waiting: 0 }] }));
  await at(1000);
  expect(atChecks()).toEqual([]);
});

it.each([['crowd-concourse', 5], ['crowd-entrance', 4]])('nobody in %s stands within %i m of his double, nor of a guard, who is the office man', async (group, apart) => {
  const store = createStationStore();
  store.receive(makeSnapshot(1));
  await mountCrowd(true, store);
  await at(1000);
  const matrix = new Matrix4();
  for (const id of CROWD_IDS) {
    const models = figures[id].map((lod) => (lod.children[0] as Mesh).geometry);
    const same = (root!.state.scene.getObjectByName(group)!.getObjectsByProperty('isInstancedMesh', true) as InstancedMesh[])
      .filter((mesh) => models.includes(mesh.geometry))
      .flatMap((mesh) => Array.from({ length: mesh.count }, (_, i) => (mesh.getMatrixAt(i, matrix), new Vector3().setFromMatrixPosition(matrix))));
    expect(same.length, id).toBeGreaterThan(0);
    same.forEach((a, i) => same.slice(0, i).forEach((b) => expect(a.distanceTo(b), `${id} at ${a.x}, ${a.z}`).toBeGreaterThan(apart)));
  }
});

it('the guard gets his dark clothes in the shader, where three has the places for them', async () => {
  await mountCrowd(true);
  const guard = (root!.state.scene.getObjectByName('crowd-concourse')!.getObjectsByProperty('isInstancedMesh', true) as InstancedMesh[]).find((mesh) => mesh.material !== own)!;
  expect(guard.renderOrder, 'before the glass').toBeLessThan(0);
  const shader = { fragmentShader: ShaderLib.standard.fragmentShader } as WebGLProgramParametersWithUniforms;
  (guard.material as MeshStandardMaterial).onBeforeCompile(shader, {} as WebGLRenderer);
  const order = ['varying vec3 vViewPosition;', '#include <map_fragment>', 'float high = ', 'diffuseColor.rgb = mix(', '#include <lights_physical_fragment>'].map((line) => shader.fragmentShader.indexOf(line));
  expect(order, 'a place three has renamed').toEqual([...order].sort((a, b) => a - b));
  expect(order).not.toContain(-1);
});

it('from the street one sees the people of the hall down the stairs, and nobody on the platforms', async () => {
  await mountCrowd(true);
  setShellView('street');
  await at(1000);
  const shown = (name: string): boolean => root!.state.scene.getObjectByName(name)!.visible;
  expect(['crowd-concourse', 'crowd-1', 'crowd-2'].map(shown)).toEqual([true, false, false]);
  setShellView('solid');
});
