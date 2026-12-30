import { BufferGeometry, CatmullRomCurve3, CircleGeometry, Color, Float32BufferAttribute, InstancedMesh, MathUtils, Matrix4, Vector3, type Material } from 'three';
import { mulberry32 } from '../crowd/mulberry32';
import { ThingShades, type Caster } from '../scene/thrown';
import { ARCHES } from './busStation';
import { Exhaust, type Pipe } from './exhaust';
import { ISLAND } from './fountain';
import type { Spot } from './people';
import { SHINE, Solid, type Shine } from './solid';
import { groundAt } from './thamrin';

const PAINT = '#FFFFFF';
const GLASS = '#2B3238';
const TYRE = '#1C1D1F';
const RIM = '#8E9398';
const HEADLIGHT = '#FFF1D6';
const TAIL = '#D0261A';
/** Half a length and half a width, in metres. */
export const CAR = { long: 2.15, wide: 0.86 } as const;
export const BUS = { long: 6, wide: 1.25 } as const;

/** What of them throws a shadow: the body of a car, and over it the cabin. */
const CASTERS = {
  car: { low: [0, 2.1, 0.84, 0.95], high: [-0.3, 1.5, 0.7, 1.66], under: 0.2 },
  bus: { low: [0, 6, 1.25, 3.05], under: 0.28 },
} as const satisfies Record<string, Caster>;
/** Their smoke: about a third of the cars have some, and most of the buses, whose is thicker and darker. Thin enough to be seen only at the second look. */
const PIPES = {
  car: { at: [-2.2, 0.27, 0.42], share: 0.35, thick: 0.3, pale: 0.5, life: 1.4 },
  bus: { at: [-6.05, 0.4, -0.8], share: 0.8, thick: 0.45, pale: 0.2, life: 2.2 },
} as const satisfies Record<string, Pipe>;

function wheels(s: Solid, at: readonly number[], radius: number, wide: number): Solid {
  for (const x of at) {
    for (const side of [-1, 1]) {
      s.tube([x, radius, side * (wide - 0.22)], [x, radius, side * wide], radius, radius, 12, TYRE);
      s.add(new CircleGeometry(radius * 0.58, 8).rotateY(side > 0 ? 0 : Math.PI).translate(x, radius, side * (wide + 0.01)), RIM);
    }
  }
  return s;
}

/** Of a family van of no maker, from its nose to its tail: how far along, its lower edge, the sill of its windows, its top, and half its width there and at the doors. */
const HULL = [
  [2.15, 0.36, 0.6, 0.7, 0.42, 0.58],
  [2.08, 0.27, 0.7, 0.82, 0.56, 0.74],
  [1.88, 0.24, 0.8, 0.94, 0.64, 0.83],
  [1.2, 0.24, 0.93, 1.08, 0.7, 0.86],
  [0.42, 0.24, 0.95, 1.56, 0.62, 0.86],
  [0.05, 0.24, 0.95, 1.66, 0.62, 0.86],
  [-0.85, 0.24, 0.96, 1.7, 0.62, 0.86],
  [-1.6, 0.24, 0.98, 1.64, 0.61, 0.86],
  [-1.92, 0.25, 0.99, 1.52, 0.58, 0.84],
  [-2.06, 0.27, 0.98, 1.08, 0.62, 0.8],
  [-2.13, 0.3, 0.76, 0.86, 0.58, 0.74],
  [-2.15, 0.38, 0.62, 0.72, 0.44, 0.6],
] as const;

/** Round it, from the lower edge on one side over the top to that on the other; smooth, so its edges are round. */
function hull(s: Solid): Solid {
  const rings = HULL.map(([x, low, sill, top, over, wide]) => {
    const half = [[low, wide * 0.94], [(low + sill) / 2, wide], [sill, wide * 0.98], [top - 0.07, over + 0.05], [top - 0.015, over - 0.1]] as const;
    return [...half.map(([y, z]) => [x, y, z]), [x, top, 0], ...[...half].reverse().map(([y, z]) => [x, y, -z])];
  });
  const [stations, around] = [rings.length, rings[0]!.length];
  const parts = new Map<string, { shine: Shine; index: number[] }>();
  const face = (color: string, shine: Shine, a: number, b: number, c: number, d: number): void => {
    if (!parts.has(color)) parts.set(color, { shine, index: [] });
    parts.get(color)!.index.push(a, b, c, a, c, d);
  };
  for (let i = 1; i < stations; i++) {
    for (let j = 1; j < around; j++) {
      // 0 at the lower edge of either side, 4 along the middle of the roof.
      const up = Math.min(j - 1, around - 1 - j);
      const [glass, lamp] = [(i === 4 && up > 1) || (i > 4 && i < 8 && up === 2) || (i === 9 && up > 2), up === 1 && (i === 2 || i === 10)];
      const [color, shine] = glass ? [GLASS, SHINE.pane] as const : lamp ? [i === 2 ? HEADLIGHT : TAIL, SHINE.night] as const : [PAINT, SHINE.gloss] as const;
      const [a, b] = [(i - 1) * around + j - 1, i * around + j - 1];
      face(color, shine, a, a + 1, b + 1, b);
    }
  }
  // Nose and tail are closed across, the nose with a dark slit between the lamps.
  const last = (stations - 1) * around;
  for (let j = 1; j < around / 2; j++) {
    const other = around - 1 - j;
    face(j === 2 ? GLASS : PAINT, j === 2 ? SHINE.pane : SHINE.gloss, j - 1, other + 1, other, j);
    face(PAINT, SHINE.gloss, last + j, last + other, last + other + 1, last + j - 1);
  }
  const whole = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(rings.flat(2), 3)).setIndex([...parts.values()].flatMap(({ index }) => index));
  whole.computeVertexNormals();
  for (const [color, { shine, index }] of parts) s.add(whole.setIndex(index), color, shine);
  return s;
}

/** Its body takes the tint; the front looks to +x. */
export function car(): Solid {
  const { long, wide } = CAR;
  const s = new Solid().box([-long + 0.25, 0.1, -wide + 0.14], [long - 0.25, 0.36, wide - 0.14], TYRE);
  return wheels(hull(s), [-1.3, 1.35], 0.32, wide + 0.015);
}

/** A plain city bus: grey, with a band of windows and no name. */
export function bus(): Solid {
  const { long, wide } = BUS;
  const s = new Solid()
    .box([-long, 0.32, -wide], [long, 1.35, wide], PAINT, SHINE.gloss)
    .box([-long + 0.03, 1.35, -wide + 0.03], [long - 0.03, 2.55, wide - 0.03], GLASS, SHINE.pane)
    .box([-long, 2.55, -wide], [long, 3, wide], PAINT, SHINE.gloss)
    .box([-3.4, 3, -0.85], [1.2, 3.22, 0.85], '#D8D8D6')
    .box([-long + 0.3, 0.1, -wide + 0.12], [long - 0.3, 0.32, wide - 0.12], TYRE);
  for (const side of [-1, 1]) {
    const [a, b] = [Math.min(side * wide * 0.55, side * wide * 0.95), Math.max(side * wide * 0.55, side * wide * 0.95)];
    s.box([long - 0.05, 0.7, a], [long + 0.03, 0.84, b], HEADLIGHT, SHINE.night);
    s.box([-long - 0.03, 0.75, a], [-long + 0.05, 0.9, b], TAIL, SHINE.night);
  }
  return wheels(s, [-3.2, 3.5], 0.48, wide + 0.02);
}

/** Across one half of the road: the middle of the bus lane, of the lane beside it and of the next one, then the two edges of what people have when the road is closed to cars. */
export type Across = readonly [bus: number, inner: number, outer: number, from: number, to: number];
/** z at an x, from north to south; between the two halves lies the ring round the pond. The roads are the map's and the model's. */
type Row = readonly [x: number, ...Across];
const EAST: readonly [readonly Row[], readonly Row[]] = [
  [
    [300, 16.7, 20, 23.1, 19.4, 28],
    [200, 12.1, 15.4, 18.4, 14.8, 21.5],
    [100, 6.2, 9.4, 12.5, 8.7, 14.8],
    [60, 2.95, 7.3, 10.6, 5.7, 15.4],
    [-20, 2.95, 7.3, 10.6, 5.7, 15.4],
    [-100, 2.95, 7.3, 10.6, 5.8, 15.4],
    [-122, 4.05, 8.2, 11.1, 6.6, 15.4],
    [-200, 4.05, 8.2, 11.1, 6.6, 15.4],
    [-275, 4.05, 8.2, 11.1, 6.6, 15.4],
    [-290, 4.2, 9.4, 12.4, 7.3, 15.8],
    [-300, 4.7, 10.7, 14.2, 9.5, 17.8],
    [-310, 7.5, 14.9, 18.7, 13.8, 22.4],
    [-320, 13.5, 21.4, 25.4, 20.2, 29],
    [-330, 20.2, 28.2, 32.2, 25.4, 34.4],
  ],
  [
    [-455, 9.6, 16.6, 20.3, 12.4, 22],
    [-470, 5.7, 10.8, 14.6, 8, 18.2],
    [-500, 5.3, 9.1, 13.2, 7.4, 18.4],
    [-600, 5.5, 9.4, 13.7, 7.6, 18.8],
  ],
];
const WEST: typeof EAST = [
  [
    [300, -0.5, -4.4, -7.6, -3.2, -12],
    [200, -3.9, -6.9, -10, -6.6, -13],
    [100, -5.5, -8.9, -12, -8.1, -14.2],
    [60, -3.75, -8.1, -11.4, -6.5, -16.2],
    [-20, -3.75, -8.1, -11.4, -6.5, -16.2],
    [-100, -3.75, -8.1, -11.4, -6.6, -16.2],
    [-122, -4.85, -9, -11.9, -7.5, -16.2],
    [-200, -4.85, -9, -11.9, -7.5, -16.2],
    [-275, -4.85, -9, -11.9, -7.5, -16.2],
    [-290, -4.85, -8.8, -11.9, -7.6, -15],
    [-300, -5.3, -8.9, -12.1, -7.6, -15.6],
    [-310, -7.4, -11.6, -14.8, -9.9, -19.4],
    [-320, -11.9, -17.4, -21.3, -14.8, -25.4],
    [-330, -19.2, -26, -30.3, -22.4, -33.6],
  ],
  [
    [-455, -8.1, -16.6, -20.4, -14.5, -24.6],
    [-462, -4.4, -12.3, -16.1, -10, -19.8],
    [-470, -2.9, -8.9, -12.8, -7.4, -16.8],
    [-500, -2.2, -6.1, -10.2, -4.6, -15.6],
    [-600, -1.4, -5.2, -9.2, -3.6, -13.8],
  ],
];
/** The same round the pond, east and west: metres from the middle of its island. */
const RING = { 1: [54.8, 57.9, 61.2, 56.6, 63.3], [-1]: [54.8, 57.9, 61.2, 56.6, 65] } as const satisfies Record<-1 | 1, Across>;
const RING_DEGREES = [55, 73, 91, 109, 127] as const;

/** On the left: southwards in the east, northwards in the west, each half round the pond. `at`: where across the road. */
export function lane(side: -1 | 1, at: (across: Across) => number): CatmullRomCurve3 {
  const [north, south] = side < 0 ? WEST : EAST;
  const point = ([x, ...across]: Row): Vector3 => new Vector3(x, 0, at(across));
  const ring = RING_DEGREES.map((degrees) => {
    const a = side * MathUtils.degToRad(degrees);
    return new Vector3(ISLAND.x + Math.cos(a) * at(RING[side]), 0, ISLAND.z + Math.sin(a) * at(RING[side]));
  });
  const line = [...north.map(point), ...ring, ...south.map(point)];
  const curve = new CatmullRomCurve3(side < 0 ? line.reverse() : line);
  // Between two points of the table the curve hurries or lingers: its steps have to meet them, or the vehicles do so too.
  curve.arcLengthDivisions = 80 * (line.length - 1);
  return curve;
}

/** Shared evenly by the four lanes of cars and the two of buses. */
const [CARS, BUSES] = [32, 6];
/** Everyday colours of cars, none of a brand or an operator. */
const TINTS = ['#E4E4E1', '#E4E4E1', '#A9ADB1', '#6B7075', '#33363A', '#8C8375'] as const;
/** Over this many metres a vehicle comes in and goes out at the ends of the road, far off. */
const FADE_M = 18;

/** Who goes along a line comes in and goes out at its ends alone: whether somebody is there is asked when a new turn begins, or `atOnce`. */
export class Turns {
  private readonly turn: Float64Array;
  private readonly on: Uint8Array;

  constructor(many: number) {
    this.turn = new Float64Array(many).fill(NaN);
    this.on = new Uint8Array(many);
  }

  there(i: number, turn: number, wanted: boolean, atOnce: boolean): boolean {
    if (atOnce || turn !== this.turn[i]) {
      this.turn[i] = turn;
      this.on[i] = wanted ? 1 : 0;
    }
    return this.on[i] === 1;
  }
}

export interface Traffic {
  meshes: InstancedMesh[];
  /** Of their shadows. */
  shade: Material;
  smoke: Exhaust['mesh'][];
  /** Where everybody is `seconds` after the start; null: nobody is there. `open`: cars may come, else those on the road drive out; `atOnce`: the clock has jumped, nobody saw them drive. Whether a car is on the road. */
  move(seconds: number | null, open?: boolean, atOnce?: boolean): boolean;
}

/** A bus stands so many seconds at the bus station, and slows down and speeds up by so many metres a second each second. */
export const STOP_S = 10;
const RAMP = 1.1;

/** How far one has come `t` seconds after it came in; `stop`: the metres after which it stands for a while. */
function metres(t: number, speed: number, stop?: number): number {
  if (stop === undefined) return t * speed;
  const ramp = speed / RAMP;
  const stands = stop / speed + ramp / 2;
  const goes = stands + STOP_S;
  if (t < stands - ramp) return t * speed;
  if (t < stands) return stop - (RAMP * (stands - t) ** 2) / 2;
  if (t < goes) return stop;
  if (t < goes + ramp) return stop + (RAMP * (t - goes) ** 2) / 2;
  return stop + (t - goes - ramp / 2) * speed;
}

/** After how many metres of a lane, which is `length` long, its x is this one. */
function metresTo(x: number, curve: CatmullRomCurve3, length: number): number {
  const points = curve.getSpacedPoints(4000);
  return (points.findIndex((p, i) => i > 0 && (p.x - x) * (points[i - 1]!.x - x) <= 0) / 4000) * length;
}

const NOBODY = new Matrix4().makeScale(0, 0, 0);

/** Of a lane: metres a second, where buses stop, the seconds from end to end, and how many of them each is ahead at the start. All drive by one formula, so nobody ever drives into another. */
interface Flow {
  curve: CatmullRomCurve3;
  length: number;
  speed: number;
  stop: number | undefined;
  takes: number;
  ahead: number[];
  /** Of cars; buses always drive. */
  turns: Turns | null;
  mesh: InstancedMesh;
  /** The number of its first vehicle in the mesh. */
  first: number;
}

/**
 * Cars and buses in the streets: decoration, not data (`assumption`). Two draws, as many for their smoke, and one for their shadows. Everybody's place is a formula of the time, so nothing is kept from
 * frame to frame. A bus stops behind the arch of the bus station that lies farthest ahead.
 */
export function traffic(material: Material): Traffic {
  const rand = mulberry32(74);
  const made = (name: string, shape: Solid, count: number, tint: () => string): InstancedMesh => {
    const mesh = new InstancedMesh(shape.geometry(), material, count);
    mesh.name = name;
    for (let i = 0; i < count; i++) mesh.setColorAt(i, new Color(tint()));
    // They move, and a sphere round all of them would be the whole street.
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.renderOrder = -0.32;
    return mesh;
  };
  const meshes = [made('cars', car(), CARS, () => TINTS[Math.floor(rand() * TINTS.length)]!), made('buses', bus(), BUSES, () => '#C4C6C6')] as const;
  const shades = new ThingShades('traffic-shades', CARS + BUSES);
  const flow = (mesh: InstancedMesh, first: number, count: number, curve: CatmullRomCurve3, speed: number, stopX?: number): Flow => {
    const length = curve.getLength();
    const stop = stopX === undefined ? undefined : metresTo(stopX, curve, length);
    const takes = length / speed + (stop === undefined ? 0 : STOP_S + speed / RAMP);
    // Two buses are always much farther apart than one stands.
    const spread = stop === undefined ? 0.6 : 0.3;
    return { mesh, first, curve, length, speed, stop, takes, turns: mesh === meshes[0] ? new Turns(count) : null, ahead: Array.from({ length: count }, (_, i) => ((i + rand() * spread) * takes) / count) };
  };
  const flows = ([-1, 1] as const).flatMap((side, i) => {
    const [from, to] = side < 0 ? ARCHES[2] : ARCHES[0];
    return [
      flow(meshes[1], (i * BUSES) / 2, BUSES / 2, lane(side, ([bus]) => bus), 9, (from + to) / 2),
      flow(meshes[0], (i * CARS) / 2, CARS / 4, lane(side, ([, inner]) => inner), 11.5),
      flow(meshes[0], (i * CARS) / 2 + CARS / 4, CARS / 4, lane(side, ([, , outer]) => outer), 10),
    ];
  });
  const smokes = [new Exhaust('cars-smoke', CARS, PIPES.car), new Exhaust('buses-smoke', BUSES, PIPES.bus)] as const;
  const [at, along, place] = [new Vector3(), new Vector3(), new Matrix4()];
  const spot: Spot = { x: 0, y: 0, z: 0, dx: 1, dz: 0 };
  /** Where the i-th one of a flow is at a second, and how big yet. */
  const placeOf = ({ curve, length, speed, stop, takes, ahead }: Flow, i: number, seconds: number): { spot: Spot; size: number } => {
    const gone = MathUtils.clamp(metres((ahead[i]! + seconds) % takes, speed, stop), 0, length);
    curve.getPointAt(gone / length, at);
    curve.getTangentAt(gone / length, along);
    Object.assign(spot, { x: at.x, y: groundAt(at.x, at.z), z: at.z, dx: along.x, dz: along.z });
    return { spot, size: Math.min(1, gone / FADE_M, (length - gone) / FADE_M) };
  };
  return {
    meshes: [...meshes, shades.mesh],
    shade: shades.mesh.material as Material,
    smoke: smokes.map(({ mesh }) => mesh),
    move(seconds, open = true, atOnce = false) {
      let cars = false;
      for (const mesh of meshes) mesh.visible = seconds !== null;
      shades.mesh.count = 0;
      shades.mesh.visible = false;
      if (seconds === null) {
        for (const smoke of smokes) smoke.show(null);
        return cars;
      }
      for (const flow of flows) {
        const { mesh, first, takes, turns } = flow;
        const kind = mesh === meshes[0] ? 0 : 1;
        flow.ahead.forEach((start, i) => {
          if (turns) {
            if (!turns.there(i, Math.floor((start + seconds) / takes), open, atOnce)) {
              mesh.setMatrixAt(first + i, NOBODY);
              return;
            }
            cars = true;
          }
          const { spot: { x, y, z, dx, dz }, size } = placeOf(flow, i, seconds);
          mesh.setMatrixAt(first + i, place.makeRotationY(-Math.atan2(dz, dx)).scale(along.setScalar(size)).setPosition(x, y, z));
          if (size > 0) shades.add(place.elements, kind ? CASTERS.bus : CASTERS.car);
          smokes[kind].follow(first + i, seconds, (then) => placeOf(flow, i, then));
        });
        mesh.instanceMatrix.needsUpdate = true;
      }
      meshes[0].visible = cars;
      shades.send();
      // Behind cars that left with a jump of the clock nothing stays in the air.
      smokes[0].show(atOnce && !cars ? null : seconds);
      smokes[1].show(seconds);
      return cars;
    },
  };
}
