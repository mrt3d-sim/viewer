import { CatmullRomCurve3, Color, InstancedMesh, MathUtils, Matrix4, Vector3, type MeshStandardMaterial } from 'three';
import { mulberry32 } from '../crowd/crowdMath';
import { ISLAND } from './fountain';
import { SHINE, Solid } from './solid';
import { groundAt } from './thamrin';

const GLASS = '#2B3238';
const TYRE = '#1C1D1F';
const HEADLIGHT = '#FFF1D6';
const TAIL = '#D0261A';
/** Half a length and half a width, in metres. */
export const CAR = { long: 2.15, wide: 0.86 } as const;
export const BUS = { long: 6, wide: 1.25 } as const;

function wheels(s: Solid, at: readonly number[], radius: number, wide: number): Solid {
  for (const x of at) for (const side of [-1, 1]) s.tube([x, radius, side * (wide - 0.22)], [x, radius, side * wide], radius, radius, 10, TYRE);
  return s;
}

function lights(s: Solid, long: number, wide: number, low: number): Solid {
  for (const side of [-1, 1]) {
    const [a, b] = [Math.min(side * wide * 0.55, side * wide * 0.95), Math.max(side * wide * 0.55, side * wide * 0.95)];
    s.box([long - 0.05, low, a], [long + 0.03, low + 0.14, b], HEADLIGHT, SHINE.night);
    s.box([-long - 0.03, low + 0.05, a], [-long + 0.05, low + 0.2, b], TAIL, SHINE.night);
  }
  return s;
}

/** Of no maker: a body that takes the tint, a cabin of glass that narrows to its roof. The front looks to +x. */
export function car(): Solid {
  const { long, wide } = CAR;
  const s = new Solid().box([-long, 0.3, -wide], [long, 0.88, wide], '#FFFFFF').box([-long + 0.2, 0.08, -wide + 0.1], [long - 0.2, 0.3, wide - 0.1], TYRE);
  const [foot, top] = [0.88, 1.5];
  const at = (x: number, y: number, z: number): [number, number, number] => [x, y, z];
  const [back, front, z0] = [-long + 0.1, 0.95, wide - 0.06];
  const [roofBack, roofFront, z1] = [-long + 0.5, 0.2, wide - 0.2];
  s.quad(at(front, foot, z0), at(front, foot, -z0), at(roofFront, top, -z1), at(roofFront, top, z1), GLASS)
    .quad(at(back, foot, -z0), at(back, foot, z0), at(roofBack, top, z1), at(roofBack, top, -z1), GLASS)
    .quad(at(back, foot, z0), at(front, foot, z0), at(roofFront, top, z1), at(roofBack, top, z1), GLASS)
    .quad(at(front, foot, -z0), at(back, foot, -z0), at(roofBack, top, -z1), at(roofFront, top, -z1), GLASS)
    .box([roofBack, top - 0.02, -z1], [roofFront, top + 0.05, z1], '#FFFFFF');
  return lights(wheels(s, [-1.3, 1.35], 0.32, wide + 0.02), long, wide, 0.55);
}

/** A plain city bus: grey, with a band of windows and no name. */
export function bus(): Solid {
  const { long, wide } = BUS;
  const s = new Solid()
    .box([-long, 0.32, -wide], [long, 1.35, wide], '#FFFFFF')
    .box([-long + 0.03, 1.35, -wide + 0.03], [long - 0.03, 2.55, wide - 0.03], GLASS)
    .box([-long, 2.55, -wide], [long, 3, wide], '#FFFFFF')
    .box([-3.4, 3, -0.85], [1.2, 3.22, 0.85], '#D8D8D6')
    .box([-long + 0.3, 0.1, -wide + 0.12], [long - 0.3, 0.32, wide - 0.12], TYRE);
  return lights(wheels(s, [-3.2, 3.5], 0.48, wide + 0.02), long, wide, 0.7);
}

/** x, then z in the middle of the bus lane, of the lane beside it and of the next one. From north to south; between the two halves lies the ring round the pond. The roads are the map's and the model's. */
type Row = readonly [x: number, bus: number, inner: number, outer: number];
const EAST: readonly [readonly Row[], readonly Row[]] = [
  [
    [300, 16.7, 20, 23.1],
    [200, 12.1, 15.4, 18.4],
    [100, 6.2, 9.6, 12.3],
    [60, 2.95, 7.3, 10.6],
    [-20, 2.95, 7.3, 10.6],
    [-100, 2.95, 7.3, 10.6],
    [-122, 4.05, 8.2, 11.1],
    [-200, 4.05, 8.2, 11.1],
    [-275, 4.05, 8.2, 11.1],
    [-290, 4.2, 9.4, 12.4],
    [-300, 4.7, 10.7, 14.2],
    [-310, 7.5, 14.9, 18.7],
    [-320, 13.5, 21.4, 25.4],
    [-330, 20.2, 28.2, 32.2],
  ],
  [
    [-455, 9.6, 17.4, 21.2],
    [-470, 5.7, 10.8, 14.6],
    [-500, 5.3, 9.1, 13.2],
    [-600, 5.5, 9.4, 13.7],
  ],
];
const WEST: typeof EAST = [
  [
    [300, -0.5, -4.4, -7.6],
    [200, -3.9, -6.9, -9.6],
    [100, -5.5, -9.1, -11.3],
    [60, -3.75, -8.1, -11.4],
    [-20, -3.75, -8.1, -11.4],
    [-100, -3.75, -8.1, -11.4],
    [-122, -4.85, -9, -11.9],
    [-200, -4.85, -9, -11.9],
    [-275, -4.85, -9, -11.9],
    [-290, -4.85, -8.8, -11.3],
    [-300, -5.3, -8.9, -11.6],
    [-310, -7.4, -11.6, -14.8],
    [-320, -11.9, -17.4, -21.3],
    [-330, -19.2, -26, -30.3],
  ],
  [
    [-455, -8.1, -16.6, -20.4],
    [-462, -4.4, -12.3, -16.1],
    [-470, -2.9, -8.9, -12.8],
    [-500, -2.2, -6.1, -10.2],
    [-600, -1.4, -5.2, -9.2],
  ],
];
/** The same three round the pond: metres from the middle of its island. */
const RING = [54.8, 58.8, 62.4] as const;
const RING_DEGREES = [55, 73, 91, 109, 127] as const;

/** On the left: southwards in the east, northwards in the west, each half round the pond. */
function lane(side: -1 | 1, k: 0 | 1 | 2): CatmullRomCurve3 {
  const [north, south] = side < 0 ? WEST : EAST;
  const point = (row: Row): Vector3 => new Vector3(row[0], 0, row[k + 1]);
  const ring = RING_DEGREES.map((degrees) => {
    const a = side * MathUtils.degToRad(degrees);
    return new Vector3(ISLAND.x + Math.cos(a) * RING[k], 0, ISLAND.z + Math.sin(a) * RING[k]);
  });
  const line = [...north.map(point), ...ring, ...south.map(point)];
  const curve = new CatmullRomCurve3(side < 0 ? line.reverse() : line);
  curve.arcLengthDivisions = 400;
  return curve;
}

/** Everyday colours of cars, none of a brand or an operator. */
const TINTS = ['#E4E4E1', '#E4E4E1', '#A9ADB1', '#6B7075', '#33363A', '#8C8375'] as const;
/** Over this many metres a vehicle comes in and goes out at the ends of the road, far off. */
const FADE_M = 18;

export interface Traffic {
  meshes: InstancedMesh[];
  /** Where everybody is `seconds` after the start; null: nobody is there. */
  move(seconds: number | null): void;
}

/** Of a lane: metres a second, one speed for all so that nobody ever drives into another, and where each is at the start. */
interface Flow {
  curve: CatmullRomCurve3;
  length: number;
  speed: number;
  starts: number[];
  mesh: InstancedMesh;
  /** The number of its first vehicle in the mesh. */
  first: number;
}

/**
 * Cars and buses in the streets: decoration, not data (`assumption`). Two draws. Everybody's place is a formula of the time, so nothing is kept from
 * frame to frame. `cars` can be divided by four and `buses` by two.
 * shortcut: nobody stops, not at the bus station and not at the crossing lights; give a lane a speed that changes when people begin to cross there.
 */
export function traffic(material: MeshStandardMaterial, cars: number, buses: number): Traffic {
  const rand = mulberry32(74);
  const made = (name: string, shape: Solid, count: number, tint: () => string): InstancedMesh => {
    const mesh = new InstancedMesh(shape.geometry(), material, count);
    mesh.name = name;
    for (let i = 0; i < count; i++) mesh.setColorAt(i, new Color(tint()));
    // They are all over the streets, so one of them is always in view.
    mesh.frustumCulled = false;
    return mesh;
  };
  const meshes = [made('cars', car(), cars, () => TINTS[Math.floor(rand() * TINTS.length)]!), made('buses', bus(), buses, () => '#C4C6C6')] as const;
  const flow = (mesh: InstancedMesh, first: number, count: number, curve: CatmullRomCurve3, speed: number): Flow => {
    const length = curve.getLength();
    return { mesh, first, curve, length, speed, starts: Array.from({ length: count }, (_, i) => ((i + rand() * 0.6) * length) / count) };
  };
  const flows = ([-1, 1] as const).flatMap((side, i) => [
    flow(meshes[1], (i * buses) / 2, buses / 2, lane(side, 0), 9),
    flow(meshes[0], (i * cars) / 2, cars / 4, lane(side, 1), 11.5),
    flow(meshes[0], (i * cars) / 2 + cars / 4, cars / 4, lane(side, 2), 10),
  ]);
  const [at, along, place] = [new Vector3(), new Vector3(), new Matrix4()];
  return {
    meshes: [...meshes],
    move(seconds) {
      for (const mesh of meshes) mesh.visible = seconds !== null;
      if (seconds === null) return;
      for (const { mesh, first, curve, length, speed, starts } of flows) {
        starts.forEach((start, i) => {
          const gone = (start + seconds * speed) % length;
          curve.getPointAt(gone / length, at);
          curve.getTangentAt(gone / length, along);
          const turn = -Math.atan2(along.z, along.x);
          const size = Math.min(1, gone / FADE_M, (length - gone) / FADE_M);
          mesh.setMatrixAt(first + i, place.makeRotationY(turn).scale(along.setScalar(size)).setPosition(at.x, groundAt(at.x, at.z), at.z));
        });
        mesh.instanceMatrix.needsUpdate = true;
      }
    },
  };
}
