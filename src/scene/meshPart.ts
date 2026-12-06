import { Matrix4, type BufferGeometry, type Material, type Mesh, type Object3D } from 'three';

export interface MeshPart {
  geometry: BufferGeometry;
  material: Material;
  /** The mesh's transform relative to the prop root (quantized glbs carry their scale here). */
  matrix: Matrix4;
}

/** The first mesh of a single-mesh prop root, for instancing; geometry stays owned by the loaded root. */
export function meshPart(root: Object3D): MeshPart {
  root.updateMatrixWorld(true);
  let mesh: Mesh | null = null;
  root.traverse((o) => {
    if (!mesh && (o as Mesh).isMesh) mesh = o as Mesh;
  });
  const found = mesh as Mesh | null;
  if (!found) throw new Error(`[viewer] prop ${root.name} has no mesh`);
  const material = [found.material].flat()[0];
  if (!material) throw new Error(`[viewer] prop ${root.name} has no material`);
  return { geometry: found.geometry, material, matrix: root.matrixWorld.clone().invert().multiply(found.matrixWorld) };
}
