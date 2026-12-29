import { CatmullRomCurve3, MathUtils, Vector3 } from 'three';
import { ISLAND } from './fountain';

/** Across one half of the road: the middle of the bus lane, of the lane beside it and of the next one, then the two edges of what people have when the road is closed to cars. */
export type Across = readonly [bus: number, inner: number, outer: number, from: number, to: number];
/** z at an x, from north to south; between the two halves lies the ring round the pond. The roads are the map's and the model's. */
type Row = readonly [x: number, ...Across];
const EAST: readonly [readonly Row[], readonly Row[]] = [
  [
    [300, 16.7, 19.65, 23.45, 19.4, 28],
    [200, 12.1, 15.25, 18.75, 14.8, 21.5],
    [100, 6.2, 9.35, 12.85, 8.7, 14.8],
    [60, 2.95, 7.2, 10.75, 5.7, 15.4],
    [-20, 2.95, 7.2, 10.75, 5.7, 15.4],
    [-100, 2.95, 7.2, 10.75, 5.8, 15.4],
    [-122, 4.05, 7.95, 11.55, 6.6, 15.4],
    [-200, 4.05, 7.95, 11.55, 6.6, 15.4],
    [-275, 4.05, 7.95, 11.55, 6.6, 15.4],
    [-290, 4.2, 8.9, 12.65, 7.3, 15.8],
    [-300, 4.5, 10.3, 14.7, 9.5, 17.8],
    [-310, 7.5, 14.4, 19.6, 13.8, 22.4],
    [-320, 12.95, 21.45, 26.6, 20.2, 29],
    [-330, 20.6, 27.4, 32, 25.4, 34.4],
    [-344, 32.6, 37.6, 42.32, 36.55, 45.3],
  ],
  [
    [-455, 10, 15.15, 19.92, 12.4, 22],
    [-470, 5.6, 10.6, 14.5, 8, 18.2],
    [-500, 5.3, 8.8, 12.6, 7.4, 18.4],
    [-600, 5.5, 9.4, 13.7, 7.6, 18.8],
  ],
];
const WEST: typeof EAST = [
  [
    [300, -0.5, -3.9, -7.85, -3.2, -12],
    [200, -3.9, -7, -10.65, -6.6, -13],
    [100, -5.5, -8.7, -12.35, -8.1, -14.2],
    [60, -3.75, -8, -11.55, -6.5, -16.2],
    [-20, -3.75, -8, -11.55, -6.5, -16.2],
    [-100, -3.75, -8, -11.55, -6.6, -16.2],
    [-122, -4.85, -8.75, -12.35, -7.5, -16.2],
    [-200, -4.85, -8.75, -12.35, -7.5, -16.2],
    [-275, -4.85, -8.75, -12.35, -7.5, -16.2],
    [-290, -4.85, -8.65, -12.65, -7.6, -15],
    [-300, -5.6, -8.5, -12.6, -7.6, -15.6],
    [-310, -7.4, -11, -15.4, -9.9, -19.4],
    [-320, -11.9, -17.3, -22.5, -14.8, -25.4],
    [-330, -19.2, -25.9, -31.1, -22.4, -33.6],
  ],
  [
    [-455, -7.7, -16.1, -21.2, -14.5, -24.6],
    [-462, -4.6, -11.4, -16, -10, -19.8],
    [-470, -2.5, -8.9, -12.8, -7.4, -16.8],
    [-500, -2.2, -6.1, -10.2, -4.6, -15.6],
    [-600, -1.4, -5.2, -9.2, -3.6, -13.8],
  ],
];
/** The same round the pond, east and west: metres from the middle of its island. */
const RING = { 1: [53.9, 57.45, 61.28, 56.6, 63.3], [-1]: [54.5, 58.3, 62.3, 56.6, 65] } as const satisfies Record<-1 | 1, Across>;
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
