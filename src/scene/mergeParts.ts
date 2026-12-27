import { BufferGeometry, Float32BufferAttribute, Matrix3, Mesh, Vector3, type Material, type Object3D } from 'three';

/**
 * One mesh for each material of `roots`, as they stand and as far as they show. For small things that never move: there the
 * draw calls cost more than the triangles. The new geometries belong to the caller; texture coordinates are left out. Glass is
 * then one thing, no longer drawn from far to near: that shows as soon as its panes differ in colour.
 * Materials with one name are one: each file of the station brings its own `mat.stainless`. A copy that looks different needs another name.
 */
export function mergeParts(roots: readonly Object3D[]): Mesh[] {
  const merged = new Map<Material | string, { material: Material; first: Mesh; position: number[]; normal: number[]; index: number[] }>();
  const at = new Vector3();
  const turn = new Matrix3();
  for (const root of roots) {
    root.updateMatrixWorld(true);
    root.traverseVisible((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      const material = [mesh.material].flat()[0]!;
      const into = merged.get(material.name || material) ?? { material, first: mesh, position: [], normal: [], index: [] };
      merged.set(material.name || material, into);
      const { index, attributes } = mesh.geometry;
      const position = attributes['position']!;
      const before = into.position.length / 3;
      turn.getNormalMatrix(mesh.matrixWorld);
      for (let i = 0; i < position.count; i++) {
        at.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
        into.position.push(at.x, at.y, at.z);
        at.fromBufferAttribute(attributes['normal']!, i).applyNormalMatrix(turn);
        into.normal.push(at.x, at.y, at.z);
      }
      for (let i = 0; i < (index ?? position).count; i++) into.index.push(before + (index ? index.getX(i) : i));
    });
  }
  return [...merged.values()].map(({ material, first, position, normal, index }) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
    geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3));
    geometry.setIndex(index);
    const mesh = new Mesh(geometry, material);
    mesh.castShadow = first.castShadow;
    mesh.receiveShadow = first.receiveShadow;
    return mesh;
  });
}
