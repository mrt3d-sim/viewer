import { BufferAttribute, BufferGeometry, Group, Mesh, MeshBasicMaterial } from 'three';
import { expect, it } from 'vitest';
import { mergeParts } from './mergeParts';

/** One face with normals to the side, in the small whole numbers of the station's files. */
function face(): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Int16Array([0, 0, 0, 0, 0, 32767, 32767, 0, 0]), 3, true));
  geometry.setAttribute('normal', new BufferAttribute(new Int8Array([127, 0, 0, 127, 0, 0, 127, 0, 0]), 3, true));
  return geometry;
}
const rounded = (mesh: Mesh, name: string) => Array.from(mesh.geometry.attributes[name]!.array, (v) => Math.round(v * 1000) / 1000 + 0);

it('makes one mesh for each material, with every part that shows where it stands', () => {
  const steel = new MeshBasicMaterial();
  const glass = new MeshBasicMaterial();
  const body = new Mesh(face(), steel);
  body.scale.setScalar(2);
  body.castShadow = true;
  const flap = new Mesh(face().setIndex([2, 1, 0]), glass);
  const gone = new Mesh(face(), glass);
  gone.visible = false;
  const cabinet = new Group().add(body, flap, gone);
  const turned = cabinet.clone(true);
  turned.position.set(10, 8, 0);
  turned.rotation.y = Math.PI;

  const meshes = mergeParts([cabinet, turned]);
  expect(meshes.map((m) => [m.material, m.castShadow])).toEqual([[steel, true], [glass, false]]);
  expect(rounded(meshes[0]!, 'position')).toEqual([0, 0, 0, 0, 0, 2, 2, 0, 0, 10, 8, 0, 10, 8, -2, 8, 8, 0]);
  expect(rounded(meshes[0]!, 'normal')).toEqual([1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0]);
  expect(meshes.map((m) => Array.from(m.geometry.index!.array))).toEqual([[0, 1, 2, 3, 4, 5], [2, 1, 0, 5, 4, 3]]);
});

it('takes the materials of two files for one when they have one name', () => {
  const steel = [0, 1].map(() => Object.assign(new MeshBasicMaterial(), { name: 'mat.stainless' }));
  const meshes = mergeParts([...steel.map((material) => new Mesh(face(), material)), new Mesh(face(), new MeshBasicMaterial())]);
  expect(meshes.map((m) => m.geometry.attributes['position']!.count)).toEqual([6, 3]);
  expect(meshes[0]!.material).toBe(steel[0]);
});
