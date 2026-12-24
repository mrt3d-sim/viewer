import type { InstancedMesh, Mesh, Object3D } from 'three';

/** What stands wholly over or under these heights is not in the shadow map (castBetween.ts). */
function reaches(mesh: Mesh, [low, high]: readonly [low: number, high: number]): boolean {
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  const { min, max } = mesh.geometry.boundingBox!;
  // The row of the matrix that makes the height.
  const e = mesh.matrixWorld.elements;
  const middle = (e[1]! * (min.x + max.x) + e[5]! * (min.y + max.y) + e[9]! * (min.z + max.z)) / 2 + e[13]!;
  const half = (Math.abs(e[1]!) * (max.x - min.x) + Math.abs(e[5]!) * (max.y - min.y) + Math.abs(e[9]!) * (max.z - min.z)) / 2;
  return middle + half > low && middle - half < high;
}

/**
 * Tells whether anything that throws a shadow is another than at the last call: it came, went or moved. To be asked when the renderer has worked
 * out every place, so that no part of the scene has to say that it moved. What is changed in place inside a geometry or a material goes unseen.
 * `heights`: those that count, all without.
 */
export function shadowWatch(): (scene: Object3D, heights: readonly [low: number, high: number] | null) => boolean {
  const seen: number[] = [];
  return (scene, heights) => {
    let at = 0;
    let changed = false;
    const note = (value: number): void => {
      if (seen[at] !== value) {
        seen[at] = value;
        changed = true;
      }
      at++;
    };
    const visit = (object: Object3D): void => {
      if (!object.visible) return;
      const mesh = object as InstancedMesh;
      if (mesh.isMesh && mesh.castShadow && (mesh.isInstancedMesh || !heights || reaches(mesh, heights))) {
        note(mesh.id);
        note(mesh.geometry.id);
        const place = mesh.matrixWorld.elements;
        for (let i = 0; i < 16; i++) note(place[i]!);
        if (mesh.isInstancedMesh) {
          note(mesh.count);
          note(mesh.instanceMatrix.version);
        }
      }
      for (const child of object.children) visit(child);
    };
    visit(scene);
    if (seen.length === at) return changed;
    seen.length = at;
    return true;
  };
}
