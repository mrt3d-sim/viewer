import { BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CLOSE_M, closest } from './closeUp';

function row(name: string, ...x: number[]): InstancedMesh {
  const mesh = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), x.length);
  x.forEach((at, i) => mesh.setMatrixAt(i, new Matrix4().makeTranslation(at, 0, 0)));
  mesh.name = name;
  return mesh;
}

describe('closest', () => {
  const eye = new Vector3();

  it('names the nearest one that is still waited for', () => {
    const scene = new Group().add(row('tvm', 40, 4), new Group().add(row('planter', -3)));
    expect(closest(scene, new Set(['tvm', 'planter']), eye)).toBe('planter');
    expect(closest(scene, new Set(['tvm']), eye)).toBe('tvm');
  });

  it('names nothing beyond CLOSE_M', () => {
    const scene = new Group().add(row('tvm', CLOSE_M));
    expect(closest(scene, new Set(['tvm']), eye)).toBeNull();
    expect(closest(scene, new Set(['tvm']), new Vector3(0.1, 0, 0))).toBe('tvm');
  });

  it('passes over figures that are not drawn and nodes that are no instances', () => {
    const people = row('crowd-elder', 20, 1);
    people.count = 1;
    const group = new Mesh(new BoxGeometry());
    group.name = 'crowd-elder';
    expect(closest(new Group().add(people, group), new Set(['crowd-elder']), eye)).toBeNull();
  });
});
