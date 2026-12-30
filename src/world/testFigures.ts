import { BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, OrthographicCamera, Uint8BufferAttribute, Vector3, type Object3D } from 'three';
import { CROWD_IDS, type CrowdId } from '../assets/manifest';
import type { Joints } from './gait';

/** Its joints, as `_PART` of the file has them, in centimetres. */
export const JOINTS: Joints = { hip: 0.88, knee: 0.44, shoulder: 1.33, elbow: 1.07 };

/** A figure of the station: one triangle for each part of the body, those of the hands and the shoes where hands and shoes are. */
function figure(parts: boolean): Object3D {
  const at = [[0, 1.4], [0.1, 0.6], [0.1, 0.03], [0.2, 1.2], [0.2, 0.82], [-0.1, 0.6], [-0.1, 0.03], [-0.2, 1.2], [-0.2, 0.82]] as const;
  const geometry = new BufferGeometry()
    .setAttribute('position', new Float32BufferAttribute(at.flatMap(([x, y]) => [x, y, 0, x + 0.05 * Math.sign(x), y, 0, x, y + 0.05, 0]), 3))
    .setAttribute('normal', new Float32BufferAttribute(at.flatMap(() => [0, 0, 1, 0, 0, 1, 0, 0, 1]), 3))
    .setIndex(Array.from({ length: at.length * 3 }, (_, i) => i));
  const [leg, arm] = [[88, 44, 88], [133, 107, 88]];
  const row = (p: number): number[] => [p, ...(p === 0 ? [0, 140, 88] : p % 4 === 1 || p % 4 === 2 ? leg : arm)];
  if (parts) geometry.setAttribute('_part', new Uint8BufferAttribute(at.flatMap((_, p) => [row(p), row(p), row(p)].flat()), 4));
  return new Group().add(new Mesh(geometry, new MeshStandardMaterial()));
}

/** For tests: the figures of the station, each in its three sizes; without `parts` as they were in older files. */
export const figures = (parts: boolean): Record<CrowdId, Object3D[]> => Object.fromEntries(CROWD_IDS.map((id) => [id, [0, 1, 2].map(() => figure(parts))])) as Record<CrowdId, Object3D[]>;

/** Sees all of the road from above. */
export function above(): OrthographicCamera {
  const camera = new OrthographicCamera(-900, 900, 900, -900, 1, 400);
  camera.position.set(-200, 200, 0);
  camera.lookAt(new Vector3(-200, 0, 0));
  return camera;
}
