import { Box3, BufferGeometry, Float32BufferAttribute, Mesh, MeshStandardMaterial, Triangle, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { columnHeads } from './ColumnHeads';
import { COLUMN_HEADS, inRect, PLATFORM_HEIGHT } from './layout';

/** Where in the light map each part of the ceiling of dist/shell.glb has its light: the two sides in one piece each, the middle in another place. */
const PATCHES: { z: [number, number]; at: (x: number, z: number) => [number, number] }[] = [
  { z: [-5, -1.8], at: (x, z) => [0.6452 - 0.0043 * z, 0.7297 - 0.0043 * x] },
  { z: [-1.8, 1.8], at: (x, z) => [0.3 + 0.0043 * x, 0.1525 - 0.0043 * z] },
  { z: [1.8, 5], at: (x, z) => [0.6526 - 0.0043 * z, 0.7297 - 0.0043 * x] },
];
const [X0, X1] = [-62.5, 62.5];
const corners = PATCHES.flatMap(({ z: [z0, z1], at }) => [[X0, z0], [X1, z0], [X0, z1], [X0, z1], [X1, z0], [X1, z1]].map(([x, z]) => ({ place: [x!, 0, z!], light: at(x!, z!) })));
const geometry = new BufferGeometry();
geometry.setAttribute('position', new Float32BufferAttribute(corners.flatMap(({ place }) => place), 3));
geometry.setAttribute('uv1', new Float32BufferAttribute(corners.flatMap(({ light }) => light), 2));
const ceiling = new Mesh(geometry, new MeshStandardMaterial());
ceiling.position.y = PLATFORM_HEIGHT;

const heads = columnHeads(ceiling);
const { position, normal, uv1 } = heads.geometry.attributes;
const places = Array.from({ length: position!.count }, (_, i) => ({ at: new Vector3().fromBufferAttribute(position!, i), up: normal!.getY(i), light: [uv1!.getX(i), uv1!.getY(i)] }));

it('are one mesh in the material of the ceiling', () => {
  expect(heads.material).toBe(ceiling.material);
  expect(places).toHaveLength(COLUMN_HEADS.length * 24);
});

it.each(COLUMN_HEADS.map((head) => [`${((head.x[0] + head.x[1]) / 2).toFixed(1)} ${head.z[0] < 0 ? 'west' : 'east'}`, head] as const))('the plate at %s has one light, that of the ceiling where it is like the blades or like the bare ceiling round it, and round it runs the shade between the blades', (_, head) => {
  const plate = places.filter(({ at }) => inRect(head, at.x, at.z, -1e-4));
  const { min, max } = new Box3().setFromPoints(plate.map(({ at }) => at));
  expect([min.y, max.y]).toEqual([expect.closeTo(head.y), expect.closeTo(PLATFORM_HEIGHT)]);
  const { at: lightAt } = PATCHES[head.z[0] < 0 ? 0 : 2]!;
  const [open, shade] = [head.y < 3.3 ? 3.75 : 4.4, 2.2].map((z) => lightAt((head.x[0] + head.x[1]) / 2, Math.sign(head.z[0]) * z).map((v) => expect.closeTo(v, 4)));
  // The four corners of the underside come first in a triangle that looks down, the sides have the rest.
  const index = heads.geometry.index!;
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  let undersides = 0;
  for (let i = 0; i < index.count; i += 3) {
    const corners = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    if (!corners.every((corner) => plate.includes(places[corner]!))) continue;
    const looks = new Triangle(...corners.map((corner, k) => [a, b, c][k]!.copy(places[corner]!.at)) as [Vector3, Vector3, Vector3]).getNormal(new Vector3()).y;
    if (looks < -0.5) undersides++;
    for (const corner of corners) expect(places[corner]!.light).toEqual(looks < -0.5 ? open : shade);
  }
  expect(undersides).toBe(2);
});

it('do not mirror the room on their sides, which would shine like a bright frame', () => {
  for (const { up } of places) expect(up).toBe(-1);
});
