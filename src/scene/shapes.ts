import { BoxGeometry, CylinderGeometry, Quaternion, Shape, Vector3, type BufferGeometry } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Vec3 } from './layout';

/** From one corner to the opposite one. Its edges are blunted, so that they catch the light; a sheet or a strip has none that one sees. */
export function box([x0, y0, z0]: Vec3, [x1, y1, z1]: Vec3, blunt = true): BufferGeometry {
  const size = [x1 - x0, y1 - y0, z1 - z0] as const;
  const solid = blunt && Math.min(...size) > 0.02 ? new RoundedBoxGeometry(...size, 1, 0.006) : new BoxGeometry(...size);
  // Rounded it has no index, and pieces with and without one cannot be merged.
  if (!solid.index) solid.setIndex(Array.from({ length: solid.attributes['position']!.count }, (_, i) => i));
  return solid.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
}

/** From the middle of one end to that of the other. */
export function tube(from: Vec3, to: Vec3, radius: number): BufferGeometry {
  const axis = new Vector3(...to).sub(new Vector3(...from));
  const length = axis.length();
  const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), axis.normalize());
  return new CylinderGeometry(radius, radius, length, 10).translate(0, length / 2, 0).applyQuaternion(turn).translate(...from);
}

/** A rectangle with round corners: `far` is the radius of those at +X, `near` that of the others. */
export function rounded(long: number, wide: number, far: number, near = far): Shape {
  const shape = new Shape();
  for (const [x, y, r, from] of [[1, 1, far, 0], [-1, 1, near, 0.5], [-1, -1, near, 1], [1, -1, far, 1.5]] as const) {
    shape.absarc(x * (long / 2 - r), y * (wide / 2 - r), r, from * Math.PI, (from + 0.5) * Math.PI);
  }
  return shape;
}
