import { BoxGeometry, BufferAttribute, BufferGeometry, Group, Mesh } from 'three';
import type { P3 } from './solid';
import { KINDS, RIDERS, type AllMeasures, type Kind, type Measures } from './vehicles';

const four = (front: number, rear: number, radius: number, beside: number, rearBeside = beside): Measures['wheels'] => [
  [front, radius, -beside, radius], [front, radius, beside, radius], [rear, radius, -rearBeside, radius], [rear, radius, rearBeside, radius],
];
/** What the files of the vehicles say of themselves (`assets`, docs/specification.md "Vehicles"); `vehicles.test.ts` compares it with them where they are. */
export const MEASURES: AllMeasures = {
  van: { size: [4.399, 2.197, 1.722], body: [4.399, 1.731], wheels: four(1.365, -1.385, 0.31, 0.745), rim: 0.671, pipe: [-2.13, 0.225, -0.45] },
  hatch: { size: [3.815, 2.137, 1.49], body: [3.815, 1.698], wheels: four(1.115, -1.325, 0.29, 0.735), rim: 0.6655, pipe: [-1.84, 0.215, -0.42] },
  suv: { size: [4.615, 2.281, 1.732], body: [4.615, 1.865], wheels: four(1.365, -1.325, 0.358, 0.785), rim: 0.6564, pipe: [-2.22, 0.285, -0.55] },
  sedan: { size: [4.437, 2.16, 1.471], body: [4.437, 1.717], wheels: four(1.345, -1.205, 0.3, 0.745), rim: 0.6767, pipe: [-2.15, 0.205, -0.45] },
  delivery: { size: [4.078, 2.167, 1.904], body: [4.078, 1.694], wheels: four(1.325, -1.325, 0.293, 0.725), rim: 0.6143, pipe: [-1.99, 0.225, -0.4] },
  bus: { size: [12.287, 2.986, 3.407], body: [12.076, 2.557], wheels: four(3.4, -2.55, 0.525, 1.065, 0.925), rim: 0.5429, pipe: [-6, 0.345, -0.85] },
  scooter: {
    ...{ size: [1.946, 0.736, 1.286], body: [1.946, 0.687], wheels: [[0.79, 0.25, 0, 0.25], [-0.48, 0.26, 0, 0.26]], rim: 0.7154, pipe: [-0.775, 0.392, 0.168] },
    ...{ steer: { at: [0.755, 0.25, 0], axis: [-0.4462, 0.8949, 0] } },
  },
};
/** Between these x and heights are the mirrors of a car, those of a bus on their arms, and the handlebar of a scooter: only there a vehicle is as wide as `size` says. */
const WIDEST = { car: { x: [0.55, 1.45], y: [0.9, 1.3] }, bus: { x: [5.9, 6.25], y: [2.1, 2.9] }, scooter: { x: [0.3, 0.42], y: [0.9, 1.3] } } as const;
export const widest = (kind: Kind): (typeof WIDEST)[keyof typeof WIDEST] => WIDEST[kind === 'bus' || kind === 'scooter' ? kind : 'car'];

/** Each box: its corners, its part and its finish. */
type Box = [from: P3, to: P3, part: number, finish: number];
/** Of a kind a box, a window, its wheels, what sticks out to its sides, its head lamps and what only some have. */
function vehicle(kind: Kind): Mesh {
  const { size: [long, wide, high], body: [length, narrow], wheels } = MEASURES[kind];
  const { x: [x0, x1], y: [y0, y1] } = widest(kind);
  const scooter = kind === 'scooter';
  const back = scooter ? -0.95 : -long / 2;
  const boxes: Box[] = [
    [[back, 0.25, -narrow / 2], [back + length, high, narrow / 2], 0, 1],
    [[x0, y0, -wide / 2], [x1, y1, wide / 2], scooter ? 7 : 0, 0],
    ...(scooter ? [] : [[[0.4, 0.7 * high, -0.4], [0.5, 0.9 * high, 0.4], 0, 2]]) as Box[],
    ...wheels.map(([x, y, z, r], i): Box => [[x - r, y - r, z - 0.05], [x + r, y + r, z + 0.05], scooter ? 1 + 2 * i : 1 + i, 3]),
    ...(scooter ? [[[0.65, 0.85, -0.08], [0.7, 1, 0.08], 7, 4]] : [-1, 1].map((side) => [[length / 2 - 0.05, 0.6, side * 0.45 * narrow - 0.05], [length / 2, 0.75, side * 0.45 * narrow + 0.05], 0, 4])) as Box[],
    [[-0.3, high - 0.1, -0.2], [0, high, 0.2], 5, 7],
    ...(kind === 'bus' ? [[[-0.3, high - 0.1, -0.2], [0, high, 0.2], 6, 7] as Box] : []),
  ];
  return model(kind, boxes, Math.max(long, wide, high) / 2 + 0.2, high / 2, MEASURES[kind]);
}

/** In the frame of the scooter: jacket, trousers, helmet and visor. */
const rider = (name: string): Mesh => model(name, [
  [[-0.2, 0.8, -0.22], [0.1, 1.4, 0.22], 0, 9], [[-0.2, 0.3, -0.15], [0.35, 0.85, 0.15], 0, 10], [[-0.1, 1.4, -0.12], [0.15, 1.7, 0.12], 0, 11], [[0.15, 1.5, -0.1], [0.16, 1.6, 0.1], 0, 2],
], 1, 0.9, { size: [0.55, 0.44, 1.4] });

/** Boxes in small whole numbers, as in the real files: so many metres are one, and their middle is so high. */
function model(name: string, boxes: readonly Box[], unit: number, up: number, userData: object): Mesh {
  const [places, ways, parts, index]: number[][] = [[], [], [], []];
  for (const [[ax, ay, az], [bx, by, bz], part, finish] of boxes) {
    const box = new BoxGeometry(bx - ax, by - ay, bz - az).translate((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    const first = places!.length / 3;
    const { position, normal } = box.attributes;
    for (let i = 0; i < position!.count; i++) {
      places!.push(...[position!.getX(i), position!.getY(i) - up, position!.getZ(i)].map((v) => Math.round((v / unit) * 32767)));
      ways!.push(...[normal!.getX(i), normal!.getY(i), normal!.getZ(i)].map((v) => v * 127));
      parts!.push(part, finish);
    }
    index!.push(...Array.from(box.index!.array, (i) => i + first));
  }
  const geometry = new BufferGeometry()
    .setAttribute('position', new BufferAttribute(new Int16Array(places!), 3, true))
    .setAttribute('normal', new BufferAttribute(new Int8Array(ways!), 3, true))
    .setAttribute('color', new BufferAttribute(new Uint8Array(places!.length).fill(255), 3, true))
    .setAttribute('_part', new BufferAttribute(new Uint8Array(parts!), 2))
    .setIndex(index!);
  const mesh = Object.assign(new Mesh(geometry), { name, userData });
  mesh.position.y = up;
  mesh.scale.setScalar(unit);
  return mesh;
}

/** For tests: a file of the vehicles, any of the three sizes. */
export const vehicleFile = (): Group => new Group().add(...KINDS.map(vehicle), ...RIDERS.map(rider));
