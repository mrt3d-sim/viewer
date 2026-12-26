import { useEffect, useMemo } from 'react';
import { BoxGeometry, CylinderGeometry, ExtrudeGeometry, Mesh, Quaternion, Shape, Vector2, Vector3, type BufferGeometry, type Object3D } from 'three';
import { sideExit } from './Gates';
import { BUS_GATES, CONCOURSE_Y, type Vec3 } from './layout';
import { mergeParts } from './mergeParts';

const { x: [WALL, FRONT], z: [WEST, EAST] } = BUS_GATES;
/** Metres of a cabinet: how wide and how long, and from the middle of one to that of the next. */
const [WIDE, LONG, PITCH] = [0.28, 1.3, 0.87];
const BACK = FRONT - LONG;
/** A cabinet from the side, metres behind its front and over the floor: two legs under a beam, both ends of the beam slanted, the front one for the card reader. */
const SIDE = [[0, 0], [0, 0.86], [0.17, 1.04], [LONG - 0.17, 1.04], [LONG, 0.86], [LONG, 0], [1.14, 0], [1.14, 0.76], [0.28, 0.76], [0.28, 0]] as const;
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
 * Before the stair of Entrance C one pays for the bus: three low cabinets, each with a turnstile, between two glass fences that end at the wall.
 * Form from two free photos (docs/notes.md). Made of the materials of the station's own gates, so there is no new shader program for them.
 */
export function busGates(cabinet: Object3D): Mesh[] {
  const like = (name: string): Mesh => (cabinet.getObjectByName(name) ?? cabinet.getObjectByName('ticket-gate-body')) as Mesh;
  const [steel, glass, dark] = [like('ticket-gate-body'), like('ticket-gate-flap-a-panel'), like('ticket-gate-top')];
  const parts: Mesh[] = [];
  const add = (as: Mesh, ...pieces: BufferGeometry[]): void => {
    for (const piece of pieces) parts.push(Object.assign(new Mesh(piece.translate(0, CONCOURSE_Y, 0), as.material), { receiveShadow: as.receiveShadow }));
  };
  // The first cabinet stands at the fence; the turnstile is on the left of who goes to the bus, and so the reader at the right hand.
  for (const z of [0, 1, 2].map((i) => WEST + WIDE / 2 + i * PITCH)) {
    const [x, side] = [FRONT - 0.85, z + WIDE / 2];
    add(steel, cut(SIDE, z, WIDE));
    add(dark, cut(READER, z, WIDE - 0.06));
    // One arm across the lane, two hang down.
    add(steel, tube([x, 0.88, side - 0.01], [x, 0.88, side + 0.06], 0.05), tube([x, 0.9, side], [x, 0.9, side + 0.47], 0.018));
    for (const way of [-0.26, 0.26]) add(steel, tube([x, 0.86, side + 0.03], [x + way, 0.55, side + 0.12], 0.018));
  }
  for (const [z, end] of [[WEST, BACK], [EAST, FRONT]] as const) {
    const bays = 3;
    for (let i = 0; i <= bays; i++) {
      const x = WALL + 0.03 + ((end - WALL - 0.06) * i) / bays;
      add(steel, box([x - 0.03, 0, z - 0.03], [x + 0.03, 1, z + 0.03]));
    }
    add(steel, box([WALL, 0.98, z - 0.045], [end, 1.04, z + 0.045]), box([WALL, 0.06, z - 0.025], [end, 0.12, z + 0.025]));
    add(glass, box([WALL, 0.12, z - 0.006], [end, 0.98, z + 0.006]));
  }
  return mergeParts(parts);
}

/** Those and the gates of the side exit, none of them a facility: one mesh for each material of both. The side exit throws a shadow, so it goes first. */
export function PlainGates({ cabinet, wide }: { cabinet: Object3D; wide: Object3D }) {
  const meshes = useMemo(() => mergeParts([...sideExit(cabinet, wide), ...busGates(cabinet)]), [cabinet, wide]);
  useEffect(() => () => meshes.forEach((mesh) => mesh.geometry.dispose()), [meshes]);
  return (
    <group name="plain-gates">
      {meshes.map((mesh) => (
        <primitive key={mesh.uuid} object={mesh} />
      ))}
    </group>
  );
}
