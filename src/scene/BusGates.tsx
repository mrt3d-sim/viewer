import { useEffect, useMemo } from 'react';
import { BoxGeometry, CylinderGeometry, ExtrudeGeometry, Mesh, Quaternion, Shape, Vector2, Vector3, type BufferGeometry, type Object3D } from 'three';
import { BUS_GATES, CONCOURSE_Y, type Vec3 } from './layout';
import { mergeParts } from './mergeParts';

const { x: [WALL, FRONT], z: [WEST, EAST] } = BUS_GATES;
/** Metres of a cabinet: how wide and how long, and from the middle of one to that of the next. */
const [WIDE, LONG, PITCH] = [0.28, 1.3, 0.87];
const BACK = FRONT - LONG;
/** A cabinet from the side, metres behind its front and over the floor: two legs under a beam, the end of the beam slanted for the card reader. */
const SIDE = [[0, 0], [0, 0.86], [0.17, 1.04], [LONG, 1.04], [LONG, 0], [1.14, 0], [1.14, 0.76], [0.28, 0.76], [0.28, 0]] as const;
const READER = [[0.021, 0.882], [0.151, 1.02], [0.147, 1.024], [0.016, 0.886]] as const;

const box = ([x0, y0, z0]: Vec3, [x1, y1, z1]: Vec3): BufferGeometry => new BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
const cut = (side: readonly (readonly [number, number])[], z: number, wide: number): BufferGeometry =>
  new ExtrudeGeometry(new Shape(side.map(([behind, high]) => new Vector2(FRONT - behind, high))), { depth: wide, bevelEnabled: false }).translate(0, 0, z - wide / 2);
function tube(from: Vec3, to: Vec3, radius: number): BufferGeometry {
  const axis = new Vector3(...to).sub(new Vector3(...from));
  const length = axis.length();
  const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), axis.normalize());
  return new CylinderGeometry(radius, radius, length, 10).translate(0, length / 2, 0).applyQuaternion(turn).translate(...from);
}

/**
 * Before the stair of Entrance C one pays for the bus: three low cabinets with turnstiles, and glass fences from them to the wall on both sides.
 * Form from two free photos (docs/notes.md). Made of the materials of the station's own gates, so there is no new shader program for them.
 */
export function busGates(cabinet: Object3D): Mesh[] {
  const like = (name: string): Mesh => (cabinet.getObjectByName(name) ?? cabinet.getObjectByName('ticket-gate-body')) as Mesh;
  const [steel, glass, dark] = [like('ticket-gate-body'), like('ticket-gate-flap-a-panel'), like('ticket-gate-top')];
  const parts: Mesh[] = [];
  const add = (as: Mesh, ...pieces: BufferGeometry[]): void => {
    for (const piece of pieces) parts.push(Object.assign(new Mesh(piece.translate(0, CONCOURSE_Y, 0), as.material), { castShadow: as.castShadow, receiveShadow: as.receiveShadow }));
  };
  const middle = (WEST + EAST) / 2;
  for (const z of [middle - PITCH, middle, middle + PITCH]) {
    add(steel, cut(SIDE, z, WIDE));
    add(dark, cut(READER, z, WIDE - 0.06));
    if (z < middle) continue;
    // Its turnstile, on the side of the bus passengers' right hand: one arm across the lane, two hang down.
    const [x, side] = [FRONT - 0.85, z - WIDE / 2];
    add(steel, tube([x, 0.88, side + 0.01], [x, 0.88, side - 0.06], 0.05), tube([x, 0.9, side], [x, 0.9, side - 0.47], 0.018));
    for (const way of [-0.26, 0.26]) add(steel, tube([x, 0.86, side - 0.03], [x + way, 0.55, side - 0.12], 0.018));
  }
  for (const [z, inner] of [[WEST, middle - PITCH - WIDE / 2], [EAST, middle + PITCH + WIDE / 2]] as const) {
    const bays = 3;
    for (let i = 0; i <= bays; i++) {
      const x = WALL + 0.03 + ((BACK - WALL - 0.06) * i) / bays;
      add(steel, box([x - 0.03, 0, z - 0.03], [x + 0.03, 1, z + 0.03]));
    }
    // Along the strip, then across to the first cabinet.
    const [from, to] = [Math.min(z, inner), Math.max(z, inner)];
    for (const [y0, y1, half] of [[0.98, 1.04, 0.045], [0.06, 0.12, 0.025]] as const) add(steel, box([WALL, y0, z - half], [BACK, y1, z + half]), box([BACK - half, y0, from], [BACK + half, y1, to]));
    add(glass, box([WALL, 0.12, z - 0.006], [BACK, 0.98, z + 0.006]), box([BACK - 0.006, 0.12, from], [BACK + 0.006, 0.98, to]));
  }
  return mergeParts(parts);
}

export function BusGates({ cabinet }: { cabinet: Object3D }) {
  const meshes = useMemo(() => busGates(cabinet), [cabinet]);
  useEffect(() => () => meshes.forEach((mesh) => mesh.geometry.dispose()), [meshes]);
  return (
    <group name="bus-gates">
      {meshes.map((mesh) => (
        <primitive key={mesh.uuid} object={mesh} />
      ))}
    </group>
  );
}
