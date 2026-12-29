import type { StationFacilityId as FacilityId } from '../assets/facilityIds';
import type { Spot } from '../obstacles/obstacles';
import { ENTRANCES, FACILITY_LAYOUT, PASSAGES, PLATFORM_Y, SECURITY_CHECKS, type GateId } from '../scene/layout';
import { BLOCK_B } from '../world/entranceHouses';
import { doorstep, flightOf, PACE, PAVEMENT, type Leg, type Way } from './walk';

/** Before each entrance two steps go up to its floor, at the edge of which its passage begins: there, and the way in. B has one opening for each way. */
const DOORS = {
  A: doorstep([PASSAGES.A[1]!.x[0], ENTRANCES['ENT-A'].position[2]], [1, 0]),
  'B in': doorstep([37.5, BLOCK_B.z[1]], [0, -1]),
  'B out': doorstep([25.4, BLOCK_B.z[1]], [0, -1]),
  D: doorstep([PASSAGES.D[0]!.x[0], ENTRANCES['ENT-D'].position[2]], [1, 0]),
  E: doorstep([PASSAGES.E[0]!.x[1], ENTRANCES['ENT-E'].position[2]], [-1, 0]),
  F: doorstep([PASSAGES.F[1]!.x[1], ENTRANCES['ENT-F'].position[2]], [-1, 0]),
} as const;
type Door = keyof typeof DOORS;

/** Up or down a flight, so many metres left of its middle: everybody keeps left, on stairs and escalators too. */
type Over = { over: FacilityId | Door; up: boolean; left: number };
type Stop = Spot | { stay: number } | { pace: number; gate?: GateId } | Over;
const up = (over: FacilityId | Door, left: number): Over => ({ over, up: true, left });
const down = (over: FacilityId | Door, left: number): Over => ({ over, up: false, left });
/** Between hall and platform a way ends or begins at this height on the flight; from the hall one sees them come and go there softly (`walking.ts`), and from the platform nobody of them. */
export const CUT_M = 5.6;

/** Slower through a detector and through a gate. */
const SLOW = 0.75;
/** Through a security check (0 is before GATE-1): the bag on the belt, the detector, and the bag off it again. */
function check(n: 0 | 1): Stop[] {
  const x = SECURITY_CHECKS[n]!.machine.position[0];
  const way = n ? -1 : 1;
  return [[x - way * 4.8, -4.65], [x - way * 3.7, -4.65], [x - way * 1.45, -4.66], { stay: 1.8 }, { pace: SLOW }, [x - way * 0.35, -4.86], [x + way * 1.05, -4.86], { stay: 1.2 }, { pace: PACE }];
}
/** Through the lane of a gate line at a z; `way`: 1 where one walks +X. */
function gate(id: GateId, z: number, way: 1 | -1): Stop[] {
  const x = FACILITY_LAYOUT[id].position[0];
  return [[x - way * 1.7, z], { pace: SLOW, gate: id }, [x + way * 1.3, z], { pace: PACE }];
}

/*
 * Pieces that ways have in common. All places were found with `Paths` (`obstacles/route.ts`) round everything solid and round everybody who stands there, and are free by the test.
 * In the street the ways come out from behind the houses in the south and go behind them; in the north they go on to where the pavement ends in the haze.
 */
const FROM_SOUTH_WEST: Stop[] = [[-299, -95.4], [-306, -95.4], [-308.1, -90.6], [-308.4, -54], [-298, -39], [-297.4, -27.5], [-289, -25.4], [-262, -25.4], [-230, -25.45], [-184, -25.45], [-180, -25.3], [-177.2, -24.95], [-174.8, -24.95]];
const TO_SOUTH_WEST: Stop[] = [[-175.6, -24.05], [-179.6, -24.6], [-190, -24.6], [-230, -24.4], [-262, -24.4], [-289, -24.2], [-299, -26.2], [-299.8, -40], [-309.4, -53.4], [-309.1, -92], [-306, -97], [-299, -97]];
const FROM_NORTH_WEST: Stop[] = [[99.5, -24.4], [92, -24.4], [46, -24.4]];
const TO_NORTH_WEST: Stop[] = [[42, -21.6], [46, -25.4], [92, -25.4], [99.5, -25.4]];
const TO_SOUTH_EAST: Stop[] = [[-130, 25.2], [-200, 25.2], [-262, 25.4], [-289, 25.4], [-297, 26.2], [-297.4, 34], [-292.4, 50], [-292.4, 113], [-289, 117.4], [-276, 117.4]];
const FROM_NORTH_EAST: Stop[] = [[99.5, 25.4], [92, 25.4], [73, 25.4]];
const TO_NORTH_EAST: Stop[] = [[92, 24.4], [99.5, 24.4]];
/** In at A, along its passage and through the check. */
const IN_AT_A: Stop[] = [
  ...FROM_SOUTH_WEST, [-171.6, -22.2], up('A', -0.35), [-167.5, -22], down('STR-C1', 0.55), [-141.4, -22.1], [-139.2, -23.2], [-136, -22.8], [-134.5, -21.5], [-133, -19], [-133.25, -18.76], [-133.5, -11.51], [-133, -11.01], [-132.6, -11], [-129.75, -8.27], [-129, -8],
  [-123, -8.02], [-122.5, -8.52], [-122.25, -8.52], [-115.25, -7.52], [-110.75, -8.02], [-110, -8], [-99, -7.52], [-98.5, -8.02], [-95.25, -7.52], [-90, -8], [-70, -7.6], [-57.5, -6.77], [-56.25, -5.27], [-56, -5.27], [-52, -5.4], ...check(0),
];
/** From the gates in the south to A, and out of it. */
const OUT_AT_A: Stop[] = [
  [-46.25, -1.52], [-46.25, -1.77], [-46.5, -2.77], [-46.75, -3.02], [-52, -4], [-59, -4.27], [-70, -4], [-85.25, -3.52], [-90.5, -4.52], [-95, -4.2], [-103.5, -3.77], [-110, -4.4], [-126.25, -4.27], [-127, -4.6], [-131, -8.27], [-136.6, -10], [-137.4, -19],
  [-138.8, -20.35], [-140.4, -21.2], [-142, -23.25], [-142.25, -23.5], up('ESC-C1', 0.22), down('A', -1.08), ...TO_SOUTH_WEST,
];
const FROM_PLATFORM_1: Stop[] = [up('ESC-P1', 0.22), [-15.6, 0.6], [-18.5, 4], [-19, 3.47], [-19.25, 3.47], [-22.75, 4.22], [-28, 4.3]];
const FROM_PLATFORM_2: Stop[] = [up('ESC-P2', 0.25), [4.9, -1.3], [5.3, 0.6]];
const TO_SOUTH_GATES: Stop[] = [[3.25, 4.22], [2.5, 4.47], [2.25, 4.22], [2, 4], [-8.75, 3.72], [-9.5, 3.47], [-12, 4], [-21.25, 3.47], [-22, 4.22], [-22.25, 4.22], [-28, 4.3]];
const TO_PLATFORM_2: Stop[] = [[-26, -4.8], [-17.6, -5.6], [-14.5, -5.27], [-13.2, -5.95], [-9, -5], [-1.25, -4.52], [2, -4.4], [5, -2.4], [5.3, 0.4], down('STR-P2', 0.45)];

export interface Journey {
  way: Way;
  /** Every so many seconds somebody sets out on it, for the first time at `first`: whole times of 0.8 s, after which the steps of an escalator are where they were. */
  every: number;
  first: number;
  /** While one of these is out of service nobody does. */
  needs: readonly FacilityId[];
}

const journey = (every: number, first: number, stops: readonly Stop[]): Journey => ({
  every,
  first,
  needs: stops.flatMap((s) => ('gate' in s ? [s.gate!] : 'over' in s && !(s.over in DOORS) ? [s.over as FacilityId] : [])),
  way: {
    y: PAVEMENT,
    legs: stops.map((s): Leg => {
      if (!('over' in s)) return s;
      const { over, ...on } = s;
      if (over in DOORS) return { flight: DOORS[over as Door], ...on };
      const flight = flightOf(over as FacilityId);
      return { flight, ...on, ...(flight.foot[1] === PLATFORM_Y ? { cut: CUT_M } : {}) };
    }),
  },
});

/**
 * Where people go who only walk along: over both pavements, and through the hall from the entrances to the platforms and back. Decoration, not data (`assumption`), like the traffic.
 * It is a timetable: with everybody there nobody comes nearer than 0.6 m to anybody else, and `journeys.test.ts` proves that over ten minutes, so nobody has to look out for others.
 * Who wants to change a way has to look for new `first`s.
 */
export const JOURNEYS: Readonly<Record<string, Journey>> = {
  'west side to the north': journey(12, 3.2, [...FROM_SOUTH_WEST, [-172.3, -26.4], [-143, -26.4], [-141.75, -26.25], [-134, -25.4], [-90, -25.5], [-21.25, -25.5], [-20, -26], [17, -26], [18, -26.4], [21, -21.6], ...TO_NORTH_WEST]),
  'west side to the south': journey(12, 7.2, [...FROM_NORTH_WEST, [42, -20.8], [21, -20.8], [14, -22.8], [-20, -22.4], [-52.5, -22.5], [-58.75, -22.25], [-90, -24.4], [-134, -24.4], [-141.5, -25.7], [-172, -25.7], ...TO_SOUTH_WEST]),
  'east side to the north': journey(12, 0.8, [
    [-276, 116.2], [-289, 116.2], [-290.6, 112], [-290.6, 50], [-296, 34], [-295.8, 27.4], [-288, 24.4], [-262, 24.4], [-200, 24], [-130, 24], [-97, 24.6], [-93, 25.75], [-60, 25.75], [-50, 24.6], [-30, 25.6], [5, 25.75], [12, 24.2], [40, 24.2], [73, 24.2], ...TO_NORTH_EAST,
  ]),
  'east side to the south': journey(12, 8, [...FROM_NORTH_EAST, [40, 25.2], [12, 25.4], [5, 26.4], [-28, 26.4], [-50, 25.4], [-60, 26.4], [-93, 26.4], [-97, 25.6], ...TO_SOUTH_EAST]),
  'A to platform 1': journey(24, 11.2, [...IN_AT_A, [-41, -4.95], [-40.3, -5.8], [-38.9, -6.5], [-37.6, -6.5], ...gate('GATE-1', -6.26, 1), [-26, -5], [-18.5, -3.8], [-17.25, -2.27], down('STR-P1', 0.45)]),
  'A to platform 2': journey(24, 16.8, [...IN_AT_A, [-39.4, -4.3], [-37.9, -4.15], ...gate('GATE-1', -4.46, 1), ...TO_PLATFORM_2]),
  'platform 1 to A': journey(24, 23.2, [...FROM_PLATFORM_1, ...gate('GATE-1', 5.4, -1), [-36.25, 5.22], ...OUT_AT_A]),
  'platform 2 to A': journey(24, 4, [...FROM_PLATFORM_2, ...TO_SOUTH_GATES, ...gate('GATE-1', 4.5, -1), [-36.75, 3.97], [-38, 3.47], [-39.5, 2.22], ...OUT_AT_A]),
  'B to the platforms': journey(24, 9.6, [
    ...FROM_NORTH_WEST, up('B in', 0), [37.5, -46.5], [37.5, -48.2], down('STR-C2', 0.5), [34.5, -21], [36.75, -15.01], [37, -14], [41, -7], ...check(1), [33.75, -4.77], ...gate('GATE-2', -4.5, -1), [24, -3.77], [18, -4.4], [9.2, -3.6], down('STR-P3', 0.9),
  ]),
  'platform 2 to B': journey(24, 15.2, [
    ...FROM_PLATFORM_2, [5.25, 0.72], [5.25, 3.22], [5.5, 3.47], [6, 4], [6, 4.47], [6.25, 4.72], [6.75, 5.22], [12.5, 4.72], [13, 4.22], [18, 4.4], ...gate('GATE-2', 4.46, 1), [30.75, 3.22], [36, 1], [39, -0.52], [39.25, -1.27], [40.5, -8], [36, -14], [34.25, -15.76], [33.2, -19], [30.5, -21.5],
    up('ESC-C2', 0.22), [25.4, -48.6], [25.4, -28], down('B out', 0), [28, -21.6], ...TO_NORTH_WEST,
  ]),
  // D has an escalator only, and that runs up.
  'platform 1 to D': journey(24, 4.8, [
    ...FROM_PLATFORM_1, ...gate('GATE-1', 6.3, -1), [-43, 8.5], [-43.5, 15], [-46.5, 19.71], [-47.25, 20.21], [-48, 20.21], [-49, 21.45], [-50, 21.8], [-59.2, 22.9], [-59.75, 23.45], [-60.5, 23.45], up('ESC-C3', 0.22), down('D', 0), [-94, 23.4], [-98, 25.4], ...TO_SOUTH_EAST,
  ]),
  'E to platform 2': journey(24, 0, [
    ...FROM_NORTH_EAST, [40, 25.4], [8, 24.8], up('E', 0.1), down('STR-C3', 0.5), [-27.6, 20.9], [-29.4, 20.35], [-31.4, 20.2], [-32.6, 19.2], [-36, 17.8], [-37.5, 16.96], [-41, 14], [-44.5, 6], [-43.75, 2.47], [-43.75, 1.72], [-46.25, -1.52], [-46.25, -1.77], [-46.5, -2.77], [-46.75, -3.02], [-49.75, -3.27], [-50.6, -3.8],
    ...check(0), [-39.4, -4.2], [-38, -3.95], ...gate('GATE-1', -3.56, 1), ...TO_PLATFORM_2,
  ]),
  'platform 2 to E': journey(24, 19.2, [
    ...FROM_PLATFORM_2, ...TO_SOUTH_GATES, ...gate('GATE-1', 3.6, -1), [-36.25, 3.72], [-38, 5.47], [-41, 6], [-40, 14], [-36.75, 17.71], [-34, 18.5], [-32.9, 21.5], [-31.5, 22.9], [-29.6, 23.15], up('ESC-C4', 0.22), down('E', -0.7), [8, 24], [40, 24.4], [73, 24.4], ...TO_NORTH_EAST,
  ]),
  'F to the platforms': journey(24, 13.6, [
    ...FROM_NORTH_EAST, [71.2, 22.4], up('F', 0.2), down('STR-C4', 0.55), [41.4, 21.5], [39.6, 21.4], [38.4, 19], [40.25, 11.21], [39.5, 8.22], [39.5, 8], [40.25, 3.47], [41, -2], ...check(1), [33.75, -4.77], ...gate('GATE-2', -5.4, -1), [23, -5.77], [18, -4.8], [9.2, -3.6], down('STR-P3', 0.9),
  ]),
  'platforms to F': journey(24, 0.8, [
    up('STR-P3', 0.9), [8.8, 3.6], [12, 4.72], [13.5, 4.22], [18, 4.4], ...gate('GATE-2', 5.36, 1), [34.75, 5.47], [36, 5], [40.4, 12], [40.6, 18.2], [41.5, 19], up('STR-C4', 0.55), down('F', 0.35), [72.6, 21.4], [78, 24.2], ...TO_NORTH_EAST,
  ]),
};
