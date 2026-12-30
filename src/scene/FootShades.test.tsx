import type { InstancedMesh } from 'three';
import { expect, it } from 'vitest';
import { stationObstacles } from '../obstacles/stationObstacles';
import { FEET, FootShades } from './FootShades';
import { CONCOURSE_Y, type Rect } from './layout';
import { mountScene } from './testRoot';

it('every cabinet of a gate and every ticket machine has the dark round its foot where it is solid', () => {
  const key = ({ x, z }: Rect): string => [...x, ...z].map((v) => v.toFixed(2)).join(' ');
  const solid = stationObstacles()
    .filter(({ name, low }) => ['GATE-1', 'GATE-2', 'side exit', 'tvm'].includes(name) && low === CONCOURSE_Y)
    .map(({ at }) => key({ x: [Math.min(...at.map(([x]) => x)), Math.max(...at.map(([x]) => x))], z: [Math.min(...at.map(([, z]) => z)), Math.max(...at.map(([, z]) => z))] }));
  expect(solid.length).toBeGreaterThan(30);
  const dark = FEET.concourse.rects.map(key);
  expect(solid.filter((at) => !dark.includes(at))).toEqual([]);
  expect(dark.length - solid.length, 'and the three lifts').toBe(3);
});

it('one draw for each floor, on its floor', async () => {
  const root = await mountScene(<FootShades />, [0, 10, 0], [0, 8, 5]);
  const meshes = root.state.scene.getObjectsByProperty('isInstancedMesh', true) as InstancedMesh[];
  expect(meshes.map(({ count, visible }) => [count, visible])).toEqual([[FEET.concourse.rects.length, true], [1, true]]);
  expect(meshes.map(({ instanceMatrix }) => instanceMatrix.array[13])).toEqual([CONCOURSE_Y, 0]);
  root.unmount();
});
