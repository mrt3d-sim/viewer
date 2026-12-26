import { BoxGeometry, CylinderGeometry, Quaternion, Vector3, type BufferGeometry } from 'three';
import type { Vec3 } from './layout';

/** From one corner to the opposite one. */
export const box = ([x0, y0, z0]: Vec3, [x1, y1, z1]: Vec3): BufferGeometry => new BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);

/** From the middle of one end to that of the other. */
export function tube(from: Vec3, to: Vec3, radius: number): BufferGeometry {
  const axis = new Vector3(...to).sub(new Vector3(...from));
  const length = axis.length();
  const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), axis.normalize());
  return new CylinderGeometry(radius, radius, length, 10).translate(0, length / 2, 0).applyQuaternion(turn).translate(...from);
}
