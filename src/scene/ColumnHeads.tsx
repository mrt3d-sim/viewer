import { useEffect, useMemo } from 'react';
import { Float32BufferAttribute, Mesh, Raycaster, Vector3, type Object3D, type Vector2 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { COLUMN_HEADS, PLATFORM_HEIGHT } from './layout';
import { box } from './shapes';

/**
 * How far from the middle of the platform its ceiling has the light that a plate needs: next to a light row it is as light as the blades look, which have no
 * light map; farther out as the bare ceiling is; and in the shade between the blades as the sides are.
 */
const [BLADES_Z, BARE_Z, SHADED_Z] = [3.75, 4.4, 2.2];
const UP = new Vector3(0, 1, 0);

/** The plates of `COLUMN_HEADS` in one mesh, in the material and the light of the ceiling beside them: they dim with it and need no shader of their own. */
export function columnHeads(ceiling: Mesh): Mesh {
  ceiling.updateWorldMatrix(true, false);
  const plates = COLUMN_HEADS.map(({ x: [x0, x1], z: [z0, z1], y }) => {
    const lightAt = (z: number): Vector2 => new Raycaster(new Vector3((x0 + x1) / 2, 0, Math.sign(z0) * z), UP).intersectObject(ceiling, false)[0]!.uv1!;
    const [open, shaded] = [lightAt(PLATFORM_HEIGHT - y > 0.05 ? BLADES_Z : BARE_Z), lightAt(SHADED_Z)];
    const plate = box([x0, y, z0], [x1, PLATFORM_HEIGHT, z1]);
    const normal = plate.attributes['normal']!;
    const light: number[] = [];
    for (let i = 0; i < normal.count; i++) {
      light.push(...(normal.getY(i) < 0 ? open : shaded).toArray());
      // The sides look down too. Turned to the room they would mirror it and shine like a frame, where the photos show a dark joint.
      normal.setXYZ(i, 0, -1, 0);
    }
    return plate.setAttribute('uv1', new Float32BufferAttribute(light, 2));
  });
  return Object.assign(new Mesh(mergeGeometries(plates), ceiling.material), { name: 'SHELL-column-heads', receiveShadow: ceiling.receiveShadow });
}

export function ColumnHeads({ shell }: { shell: Object3D }) {
  const heads = useMemo(() => columnHeads(shell.getObjectByName('SHELL-platform-ceiling') as Mesh), [shell]);
  useEffect(() => () => heads.geometry.dispose(), [heads]);
  return <primitive object={heads} />;
}
