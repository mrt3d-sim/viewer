import { useEffect, useMemo } from 'react';
import { Box3, ExtrudeGeometry, Group, Mesh, Shape, Vector2, Vector3, type BufferGeometry, type Object3D } from 'three';
import { sideExit, type GateModels } from './Gates';
import { BUS_ARMS, BUS_CABINET, BUS_GATES, BUS_RAIL, CONCOURSE_Y, SIDE_EXIT_RECT } from './layout';
import { mergeParts } from './mergeParts';
import { useNearAndFar } from './nearAndFar';
import { box, tube } from './shapes';

const { x: [WALL, FRONT], z: [WEST, EAST] } = BUS_GATES;
const { wide: WIDE, long: LONG, high: HIGH, pitch: PITCH } = BUS_CABINET;
const BACK = FRONT - LONG;
/** A cabinet from the side, metres behind its front and over the floor: two legs under a beam, both ends of the beam slanted, the front one for the card reader. */
const SIDE = [[0, 0], [0, 0.86], [0.17, HIGH], [LONG - 0.17, HIGH], [LONG, 0.86], [LONG, 0], [1.14, 0], [1.14, 0.76], [0.28, 0.76], [0.28, 0]] as const;
const READER = [[0.021, 0.882], [0.151, 1.02], [0.147, 1.024], [0.016, 0.886]] as const;

const cut = (side: readonly (readonly [number, number])[], z: number, wide: number): BufferGeometry =>
  new ExtrudeGeometry(new Shape(side.map(([behind, high]) => new Vector2(FRONT - behind, high))), { depth: wide, bevelEnabled: false }).translate(0, 0, z - wide / 2);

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
    const [x, side] = [FRONT - BUS_ARMS.behind, z + WIDE / 2];
    add(steel, cut(SIDE, z, WIDE));
    add(dark, cut(READER, z, WIDE - 0.06));
    // One arm across the lane, two hang down.
    add(steel, tube([x, 0.88, side - 0.01], [x, 0.88, side + 0.06], 0.05), tube([x, BUS_ARMS.high, side], [x, BUS_ARMS.high, side + 0.47], 0.018));
    for (const way of [-BUS_ARMS.reach, BUS_ARMS.reach]) add(steel, tube([x, 0.86, side + 0.03], [x + way, BUS_ARMS.low, side + 0.12], 0.018));
  }
  for (const [z, end] of [[WEST, BACK], [EAST, FRONT]] as const) {
    const bays = 3;
    for (let i = 0; i <= bays; i++) {
      const x = WALL + 0.03 + ((end - WALL - 0.06) * i) / bays;
      add(steel, box([x - 0.03, 0, z - 0.03], [x + 0.03, 1, z + 0.03]));
    }
    add(steel, box([WALL, 0.98, z - BUS_RAIL], [end, 1.04, z + BUS_RAIL]), box([WALL, 0.06, z - 0.025], [end, 0.12, z + 0.025]));
    add(glass, box([WALL, 0.12, z - 0.006], [end, 0.98, z + 0.006]));
  }
  return mergeParts(parts);
}

const plainGates = (cabinet: Object3D, wide: Object3D): Group => new Group().add(...mergeParts([...sideExit(cabinet, wide), ...busGates(cabinet)]));
const disposeGates = (gates: Object3D): void => gates.children.forEach((mesh) => (mesh as Mesh).geometry.dispose());
/** Only these have a model for close by. */
const { x: EXIT_X, z: EXIT_Z } = SIDE_EXIT_RECT;
const EXIT = new Box3(new Vector3(EXIT_X[0], CONCOURSE_Y, EXIT_Z[0]), new Vector3(EXIT_X[1], CONCOURSE_Y + 1, EXIT_Z[1]));

/** Those and the gates of the side exit, none of them a facility: one mesh for each material of both. The side exit throws a shadow, so it goes first. */
export function PlainGates({ cabinet, wide, nearCabinet, nearWide }: GateModels) {
  const far = useMemo(() => plainGates(cabinet, wide), [cabinet, wide]);
  const near = useMemo(() => (nearCabinet && nearWide ? plainGates(nearCabinet, nearWide) : null), [nearCabinet, nearWide]);
  useEffect(() => () => disposeGates(far), [far]);
  useEffect(() => () => void (near && disposeGates(near)), [near]);
  const pairs = useMemo(() => (near ? [{ far, near, metres: (eye: Vector3) => EXIT.distanceToPoint(eye) }] : []), [far, near]);
  useNearAndFar('gate', pairs);
  return (
    <group name="plain-gates">
      <primitive object={far} />
      {near ? <primitive object={near} /> : null}
    </group>
  );
}
