import { PLATFORM_EDGE, PLATFORM_Y, TRACK_Z, type Track } from '../scene/layout';
import { CAR_OFFSETS } from '../trains/trackMath';
import type { Obstacle } from './obstacles';
import { box, without } from './stationObstacles';

/**
 * A car as `assets` builds it (`ratangga` in params/props.yaml), in metres from its middle and over its floor, which is as high as the platform: half its length, its end wall
 * within, the one of the cab in the first and the last car, its side outside and within, its ceiling and its roof.
 */
export const CAR = { half: 10, end: 9.8, cab: 8.5, side: 1.5, lining: 1.41, ceiling: 2.3, roof: 2.55 } as const;
/** The middles of the doors on one side of a car, half as wide as one is, and how high. */
export const CAR_DOOR = { at: [-7.5, -2.5, 2.5, 7.5], half: 0.65, high: 1.85 } as const;
/** Between the doors stands a bench, so far beside them, where there is room for one so long; at its end by a door is a glass screen, and beside each door a pole. */
const BENCH = { beside: 0.25, least: 0.9, deep: 0.45, seat: 0.43, thick: 0.06, back: 0.85 } as const;
const SCREEN = { wide: 0.55, thick: 0.03, low: 0.2, high: 1.8 } as const;
const POLE = { beside: 0.12, in: 0.6, r: 0.016 } as const;

/** Everything solid of a train at its stop, its doors shut: those towards the platform are `TRAIN-1` and `TRAIN-2`. From car to car nobody goes. */
export function trainObstacles(track: Track): Obstacle[] {
  const middle = TRACK_Z[track];
  /** So far from the middle of the car; towards the platform it is below 0. */
  const at = (from: number): number => middle + Math.sign(middle) * from;
  const across = (a: number, b: number): [number, number] => (middle > 0 ? [at(a), at(b)] : [at(b), at(a)]);
  const { half, end, cab, side, lining, ceiling, roof } = CAR;
  const solid = (name: string, x: [number, number], z: [number, number], low: number, high: number): Obstacle => box(name, { x, z }, PLATFORM_Y + low, PLATFORM_Y + high);
  return CAR_OFFSETS.flatMap((offset, i) => {
    const x: [number, number] = [offset - (i === CAR_OFFSETS.length - 1 ? cab : end), offset + (i ? end : cab)];
    const doors = CAR_DOOR.at.map((door): [number, number] => [offset + door - CAR_DOOR.half, offset + door + CAR_DOOR.half]);
    const near = across(-side, -lining);
    const between = [x[0], ...doors.flat(), x[1]];
    const benches = [0, 2, 4, 6, 8]
      .map((k): [number, number] => [between[k]! + (k ? BENCH.beside : 0), between[k + 1]! - (k < 8 ? BENCH.beside : 0)])
      .filter(([from, to]) => to - from >= BENCH.least);
    return [
      // It reaches to the platform: nobody falls into a gap of 15 cm.
      solid('train', x, across(PLATFORM_EDGE - Math.abs(middle), side), -0.35, 0),
      solid('train', x, across(-side, side), ceiling, roof),
      solid('train', [offset - half, x[0]], across(-side, side), 0, roof),
      solid('train', [x[1], offset + half], across(-side, side), 0, roof),
      solid('train', x, across(lining, side), 0, roof),
      ...without([{ x, z: near }], doors.map((door) => ({ x: door, z: near }))).map((wall) => solid('train', wall.x, near, 0, roof)),
      ...doors.flatMap((door) => [solid(`TRAIN-${track}`, door, near, 0, CAR_DOOR.high), solid('train', door, near, CAR_DOOR.high, roof)]),
      ...[-1, 1].flatMap((to) => {
        const deep = (from: number): [number, number] => (to < 0 ? across(-lining, -from) : across(from, lining));
        return [
          ...benches.flatMap((bench) => [
            solid('bench', bench, deep(lining - BENCH.deep), 0, BENCH.seat),
            solid('bench', bench, deep(lining - BENCH.thick), 0, BENCH.back),
            ...bench.filter((end) => !x.includes(end)).map((end) => solid('screen', [end - SCREEN.thick, end + SCREEN.thick], deep(lining - SCREEN.wide), SCREEN.low, SCREEN.high)),
          ]),
          ...doors.flatMap(([a, b]) =>
            [a - POLE.beside, b + POLE.beside].map((pole): Obstacle => ({ name: 'pole', at: [[pole, at(to * (lining - POLE.in))]], r: POLE.r, low: PLATFORM_Y, high: PLATFORM_Y + ceiling })),
          ),
        ];
      }),
    ];
  });
}
