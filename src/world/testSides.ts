import { Vector3, type BufferGeometry } from 'three';

/** How many triangles turn their back to the light: their corners go round against their normals. */
export function insideOut({ index, attributes: { position, normal } }: BufferGeometry): number {
  const [a, b, c, n] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  let wrong = 0;
  for (let i = 0; i < index!.count; i += 3) {
    a.fromBufferAttribute(position!, index!.getX(i));
    b.fromBufferAttribute(position!, index!.getX(i + 1)).sub(a);
    c.fromBufferAttribute(position!, index!.getX(i + 2)).sub(a);
    n.fromBufferAttribute(normal!, index!.getX(i));
    if (b.cross(c).dot(n) < -1e-6) wrong++;
  }
  return wrong;
}
