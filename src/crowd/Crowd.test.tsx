import { act } from '@testing-library/react';
import { BoxGeometry, Group, InstancedMesh, Mesh, MeshStandardMaterial, type Object3D } from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CROWD_IDS, CROWD_LODS, type CrowdId } from '../assets/manifest';
import { mountScene, type TestRoot } from '../scene/testRoot';
import { createSelectionStore } from '../selection/selection';
import { SelectionProvider } from '../selection/SelectionProvider';
import { createStationStore } from '../state/store';
import { StoreProvider } from '../state/StoreProvider';
import { Crowd } from './Crowd';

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
  delete document.documentElement.dataset['motion'];
  vi.restoreAllMocks();
});

async function mountCrowd(covered: boolean): Promise<void> {
  root = await mountScene(
    <StoreProvider store={createStationStore()}>
      <SelectionProvider store={createSelectionStore()}>
        <Crowd figures={figures} covered={covered} />
      </SelectionProvider>
    </StoreProvider>,
    [0, 2, 10],
    [0, 0, 0],
  );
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

it('nobody comes in softly under the loading screen, or with less motion', async () => {
  await mountCrowd(true);
  expect(await at(1000)).toEqual([true, 1, true]);
  root!.unmount();
  document.documentElement.dataset['motion'] = 'less';
  await mountCrowd(false);
  expect(await at(1000)).toEqual([true, 1, true]);
});
