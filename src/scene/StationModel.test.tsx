import { act } from '@testing-library/react';
import { Box3, Group, Mesh, MeshStandardMaterial, NoBlending, PlaneGeometry, Vector3, type InstancedMesh, type Object3D } from 'three';
import { afterEach, expect, it } from 'vitest';
import { I18nProvider } from '../i18n/I18nProvider';
import { SelectionProvider } from '../selection/SelectionProvider';
import { createSelectionStore } from '../selection/selection';
import { createStationStore } from '../state/store';
import { StoreProvider } from '../state/StoreProvider';
import { makeSnapshot } from '../state/testMessages';
import { TOKENS } from '../styles/tokens';
import { setShellView } from './cutaway';
import { CONCOURSE_Y, PLATFORM_HEIGHT, SIDE_EXIT_RECT } from './layout';
import { fineness, NEAR_M, type NearKind } from './nearAndFar';
import { outlineRegistry } from './picking';
import { createPlaceholderAssets } from './Placeholders';
import { psdLeaves } from './Psd';
import { shadowWatch } from './shadowWatch';
import { StationModel } from './StationModel';
import { mountScene, type TestRoot } from './testRoot';

let root: TestRoot;
afterEach(() => {
  setShellView('solid');
  root.unmount();
});

const empty = createStationStore();
const selection = createSelectionStore();
const model = (assets: Partial<ReturnType<typeof createPlaceholderAssets>>, store = empty) => (
  <I18nProvider>
    <StoreProvider store={store}>
      <SelectionProvider store={selection}>
        <StationModel assets={{ ...createPlaceholderAssets(), crowd: null, ...assets }} covered={false} />
      </SelectionProvider>
    </StoreProvider>
  </I18nProvider>
);

/** The meshes under this name that the next picture shows. */
function shown(name: string): number {
  // The cutaway follows the view from the second one on.
  for (let i = 0; i < 2; i++) act(() => root.state.advance(0.01));
  const visible = (o: Object3D | null): boolean => !o || (o.visible && visible(o.parent));
  return (root.state.scene.getObjectByName(name)?.getObjectsByProperty('isMesh', true) ?? []).filter(visible).length;
}

it('has the plates round the heads of the columns with the light of the rooms, and without them where a view opens the ceiling', async () => {
  const geometry = new PlaneGeometry(126, 10).rotateX(Math.PI / 2).translate(0, PLATFORM_HEIGHT, 0);
  geometry.setAttribute('uv1', geometry.attributes['uv']!);
  const shell = new Group().add(Object.assign(new Mesh(geometry, new MeshStandardMaterial()), { name: 'SHELL-platform-ceiling' }));
  root = await mountScene(model({ shell, lit: false }), [0, 10, 0], [0, 8, 5]);
  expect(shown('SHELL-column-heads'), 'before the first picture they would only hold it up').toBe(0);
  // The page may open on a floor seen from above, and the light comes then.
  setShellView('platform');
  expect(shown('SHELL-column-heads')).toBe(0);
  root.render(model({ shell, lit: true }));
  for (const [view, plates] of [['platform', 0], ['solid', 1], ['all', 0], ['concourse', 0], ['solid', 1]] as const) {
    setShellView(view);
    expect(shown('SHELL-column-heads'), view).toBe(plates);
  }
});

it('has the sorted bins with the furniture, not before', async () => {
  const { 'waste-bin': late, ...props } = createPlaceholderAssets().props;
  root = await mountScene(model({ props }), [0, 10, 0], [0, 8, 5]);
  expect(shown('sorted-bins')).toBe(0);
  root.render(model({ props: { ...props, 'waste-bin': late } }));
  expect(shown('sorted-bins')).toBe(2);
});

it('shows from the street what one sees down its stairs and lifts, and nothing else of the station; the ground is opaque and ends in the sky', async () => {
  root = await mountScene(model({}), [0, 30, -60], [0, 18, 0]);
  setShellView('street');
  for (const name of ['escalator-concourse', 'lift-street', 'plain-gates', 'planter', 'crowd-wheelchair']) expect(shown(name), name).toBeGreaterThan(0);
  for (const name of ['escalator', 'lift', 'gates', 'security-checks', 'sorted-bins', 'psd', 'tvm']) expect(shown(name), name).toBe(0);
  const { material } = root.state.scene.getObjectByName('SHELL-street') as Mesh<PlaneGeometry, MeshStandardMaterial>;
  expect([material.blending, material.customProgramCacheKey()]).toEqual([NoBlending, expect.stringContaining('ends in the sky')]);
});

it('when the models for close by come, the screen doors stay as they stand and a lift out of order is red in them too', async () => {
  const store = createStationStore();
  store.receive(makeSnapshot(1, { facilities: [{ id: 'LFT-1', status: 'out_of_service' }] }));
  const assets = { ...createPlaceholderAssets(), crowd: null };
  root = await mountScene(model(assets, store), [0, 10, 0], [0, 8, 5]);
  const leaves = [...psdLeaves[1]];
  expect(leaves).toHaveLength(48);
  root.render(model({ ...assets, near: createPlaceholderAssets().props }, store));
  expect(psdLeaves[1].filter((leaf, i) => leaf !== leaves[i])).toEqual([]);
  const red = outlineRegistry.get('facility:LFT-1')!.map((lift) =>
    (lift.getObjectsByProperty('isMesh', true) as Mesh<PlaneGeometry, MeshStandardMaterial>[]).every(({ material }) => `#${material.emissive.getHexString()}` === TOKENS.light['crit-signal'].toLowerCase()),
  );
  expect(red).toEqual([true, true]);
});

it('draws each car, door, gate, lift and ticket machine once at any distance, close by with the model for close by; the shadows of all stay as they are', async () => {
  const { props: near } = createPlaceholderAssets();
  for (const mesh of Object.values(near).flatMap((o) => o.getObjectsByProperty('isMesh', true) as Mesh[])) {
    (mesh.material as MeshStandardMaterial).name = 'close';
    // As the loader has them.
    mesh.castShadow = false;
  }
  const store = createStationStore();
  store.receive(makeSnapshot(1, { trains: [{ id: 'TS-01', track: 1, state: 'doors_closed', position_m: 150, load: 0, delay_s: 0, scheduled_departure: '07:01:00' }] }));
  root = await mountScene(model({ near }, store), [0, 60, 0], [0, 0, 0]);
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  const { scene, camera } = root.state;

  const isShown = (o: Object3D | null): boolean => !o || (o.visible && isShown(o.parent));
  /** By model, how many of a thing's parts are drawn; of many in one draw each counts. */
  const parts = (o: Object3D): { afar: number; close: number } => {
    const out = { afar: 0, close: 0 };
    for (const mesh of o.getObjectsByProperty('isMesh', true) as InstancedMesh[]) {
      if (isShown(mesh) && mesh.layers.isEnabled(0)) out[(mesh.material as MeshStandardMaterial).name === 'close' ? 'close' : 'afar'] += mesh.isInstancedMesh ? mesh.count : 1;
    }
    return out;
  };
  const named = (name: string) => scene.getObjectByName(name)!;
  const box = new Box3();
  const { x: [west, east], z: [north, south] } = SIDE_EXIT_RECT;
  /** For afar and for close by; each has one place, so it is drawn with the one or the other. `over`: of the side exit the bus gates, which are far away, are a part. */
  const things: Record<string, { of: readonly Object3D[]; kind: NearKind; over?: Vector3 }> = {
    lift: { of: outlineRegistry.get('facility:LFT-1')!, kind: 'lift' },
    'lift to the street': { of: outlineRegistry.get('facility:LFT-2')!, kind: 'lift' },
    'gate line': { of: outlineRegistry.get('facility:GATE-1')!, kind: 'gate' },
    'side exit': { of: named('plain-gates').children, kind: 'gate', over: new Vector3((west + east) / 2, CONCOURSE_Y + 1, (north + south) / 2) },
    car: { of: [1, 7].map((i) => named('consist-TS-01').children[i]!), kind: 'car' },
  };
  const changed = shadowWatch();
  const from = (eye: Vector3): void => {
    camera.position.copy(eye);
    act(() => root.state.advance(0.01));
    scene.updateMatrixWorld();
  };
  const doors = () => [1, 2].map((track) => parts(named(`psd-track-${track}`)));
  const machines = () => parts(named('ambient-props').getObjectByName('tvm-body')!.parent!);
  const sky = new Vector3(0, 60, 0);
  from(sky);
  from(sky);
  changed(scene, [-Infinity, Infinity]);
  const afar = { doors: doors(), machines: machines() };
  for (const [name, { of, kind, over }] of Object.entries(things)) {
    expect(of, name).toHaveLength(2);
    const metres = NEAR_M[kind] * fineness(root.state);
    const top = over ?? box.setFromObject(of[0]!).getCenter(new Vector3()).setY(box.max.y);
    for (const [away, close] of [[metres * 0.9, true], [metres * 1.4, false], [40, false]] as const) {
      from(new Vector3(top.x, top.y + away, top.z));
      const [far, near] = of.map(parts) as [{ afar: number; close: number }, { afar: number; close: number }];
      expect([far.afar > 0, far.close, near.afar, near.close > 0], `${name} from ${away} m`).toEqual([!close, 0, 0, close]);
      expect(changed(scene, [-Infinity, Infinity]), `the shadows, ${name} from ${away} m`).toBe(false);
    }
  }
  // Between two of the screen doors, and before the ticket machines.
  from(new Vector3(0, 1.6, -3));
  const platform = doors();
  expect(platform[0]!.close).toBeGreaterThan(0);
  expect(platform.map(({ afar, close }) => afar + close)).toEqual(afar.doors.map(({ afar }) => afar));
  from(new Vector3(-43, 9.6, -8));
  expect(machines().close).toBeGreaterThan(0);
  expect(machines().afar + machines().close).toBe(afar.machines.afar);
  expect(changed(scene, [-Infinity, Infinity])).toBe(false);
});
