import { Matrix4, Vector3, type InstancedMesh, type Object3D } from 'three';

/** Camera distance (m) within which a phone loads LOD 0 of furniture and figures (`assumption`, by eye at 390 x 844). */
export const CLOSE_M = 6;

const matrix = new Matrix4();
const centre = new Vector3();

/** The one of `names` with an instance nearest to `eye`, within CLOSE_M; the instanced meshes in `scene` carry these names. */
export function closest<T extends string>(scene: Object3D, names: ReadonlySet<T>, eye: Vector3): T | null {
  let found: T | null = null;
  let nearest = CLOSE_M;
  scene.traverse((o) => {
    const mesh = o as InstancedMesh;
    if (!mesh.isInstancedMesh || !names.has(mesh.name as T)) return;
    if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix);
      const distance = centre.copy(mesh.geometry.boundingSphere!.center).applyMatrix4(matrix).distanceTo(eye);
      if (distance >= nearest) continue;
      nearest = distance;
      found = mesh.name as T;
    }
  });
  return found;
}
