import { Matrix4 } from 'three';
import { inRect, type Rect } from '../scene/layout';
import { ISLAND, ISLAND_Y } from './fountain';
import { kerb, KERB_M, planter, plantIn, STONE } from './furniture';
import { SHINE, uneven, type P3, type Solid } from './solid';
import { SURFACE } from './surfaces';
import { ASPHALT, box, GATES, GRASS, groundAt, PAINT, PAVEMENT_Y, PAVING, WALKS, type Flat } from './thamrin';

/**
 * Between the pavements and the houses the map has next to nothing. What lies and stands there is made up (`assumption`), as before the houses of any city, and stands for no real place: a table for each kind of it,
 * from which it is drawn and known as solid (`src/obstacles`).
 */
type Place = readonly [x0: number, x1: number, z0: number, z1: number];
type Spot = readonly [x: number, z: number];
const rect = ([x0, x1, z0, z1]: Place): Rect => ({ x: [x0, x1], z: [z0, z1] });

/** From … to, about so far apart, with one at each end. */
const steps = (from: number, to: number, every: number): number[] => {
  const n = Math.max(1, Math.round((to - from) / every));
  return Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
};
const alongX = (from: number, to: number, every: number, z: number): Spot[] => steps(from, to, every).map((x) => [x, z]);
const alongZ = (x: number, from: number, to: number, every: number): Spot[] => steps(from, to, every).map((z) => [x, z]);

/** Paved as high as the pavement beside them, up to the houses and a little under them. */
const COURTS: readonly Place[] = [
  [-250.8, -246, WALKS[1], 28.5],
  [-154.8, -116.9, WALKS[1], 57],
  [-116.9, -109.4, WALKS[1], 29.8],
  [-103.4, 33.2, WALKS[1], 33.8],
  [-88.4, -80.8, 33.8, 45],
  // Up to the shop windows, and to the two low walls.
  [-228.9, -221.9, -31.7, WALKS[0]],
  [-71.9, -43.2, -28.15, WALKS[0]],
  [-26.2, -1, -28.15, WALKS[0]],
  [-194.2, -118.2, -54, WALKS[0]],
  [-118.2, -109.4, -45.6, WALKS[0]],
  [-43.2, -26.2, -31.8, WALKS[0]],
  // From a driveway to the hedge beside it: the light of the lamps on the pavement lies on them.
  [-104.6, -103, -28.1, WALKS[0]],
  [53.9, 56.4, -28.1, WALKS[0]],
  [-163.4, -161.9, WALKS[1], 27.6],
  [-258.4, -257.6, WALKS[1], 27.6],
  // Round the house of Entrance B, which has a floor of its own.
  [-1, 23.2, -53.2, WALKS[0]],
  [23.2, 39.2, -53.2, -51.3],
  [39.2, 46.1, -53.2, WALKS[0]],
];

/** Paved on the ground of the streets. */
const PAVED: readonly Place[] = [
  [-292, -259, 44.4, 51.8],
  [-291.6, -228.4, -39.2, -33.7],
];

/** Lanes and yards for cars. The first and the last ones lead to streets of the map. */
const LANES: readonly Place[] = [
  [-257.4, -251, 29.5, 121.5],
  [-257.4, -107.4, 121.5, 127.5],
  [-251, -161.7, 39, 50.6],
  [-161.7, -155.3, 29.5, 55.6],
  [-109.2, -104.8, 29.5, 97],
  [-61, 35, 52.6, 57.6],
  [35, 75.5, 32.5, 69.5],
  [75.5, 82.5, 29.5, 97],
  [-114.4, -109.2, -85.2, -47.4],
  [-109.2, -104.8, -89.5, -30],
  [-109.2, 69, -89.5, -83],
  [47.3, 53.7, -83, -30],
  [53.7, 58.8, -80.2, -44.9],
  [29.5, 36, -244, -89.5],
];

/** A hand high behind kerb stones: lawns and beds, and what is paved for people beside the lanes. */
const LAWNS: readonly Place[] = [
  [-288.5, -259.4, 28.4, 43.6],
  [-249.4, -163.2, 26.9, 37.8],
  [-228.2, -225.7, 45.6, 50.6],
  [-180.7, -178.2, 45.6, 50.6],
  [-116.2, -110.6, 29.8, 95.5],
  [-60.8, -49.2, 34.2, 51.4],
  [-60.8, -49.4, 58.8, 95.5],
  [33.4, 72.4, 27.4, 31.6],
  [37, 74.5, 49.6, 52.4],
  [35, 74.6, 71.2, 95.4],
  [83.8, 90.4, 28, 95.5],
  [91.8, 99.6, 28, 35.4],
  [-291, -229, -33.4, -28.5],
  [-117.4, -114.7, -86, -46.4],
  [-114.4, -109.4, -67.5, -65],
  [-103.6, -84, -81, -30.6],
  [-83.3, -70.2, -41, -28.8],
  [-69, -43.4, -48.8, -28.8],
  [-26, -1.4, -48.6, -28.8],
  [17.6, 45.6, -81.6, -58.6],
  [60.4, 68.6, -81.4, -45],
  [55.4, 70, -43, -28.8],
  [70, 99.6, -40.6, -28.8],
  [-97.5, 28.6, -139.5, -91.3],
  [36.9, 92, -139.5, -91.3],
  [-55, 28.6, -198, -149.5],
  [36.9, 84, -172, -149.5],
];
const TERRACES: readonly Place[] = [
  [-250, -162.4, 50.8, 57.2],
  [-210.5, -195.9, 45.6, 50.6],
];
const RAISED_Y = 0.12;

/** Rows of bays: the corner with the smallest x and z, the way the row goes, how many, and on which side cars have a stop for their wheels. */
const ROWS: readonly { from: Spot; along: 'x' | 'z'; n: number; stop: 1 | -1 }[] = [
  ...[-243.2, -225.7, -195.7, -178.2].map((x) => ({ from: [x, 45.6] as const, along: 'x' as const, n: 6, stop: 1 as const })),
  ...([[32.5, -1], [43.5, 1], [53.5, -1], [64.5, 1]] as const).map(([z, stop]) => ({ from: [37, z] as const, along: 'x' as const, n: 15, stop })),
  { from: [-114.4, -85], along: 'z', n: 7, stop: -1 },
  { from: [-114.4, -65], along: 'z', n: 7, stop: -1 },
  { from: [53.7, -80], along: 'z', n: 14, stop: 1 },
];
const BAY = { wide: 2.5, deep: 5 } as const;
/** The bays: the middle of each, and the way a car looks that drove in forwards, in degrees from +x towards +z. */
export const BAYS: readonly (readonly [x: number, z: number, turn: number])[] = ROWS.flatMap(({ from: [x, z], along, n, stop }) =>
  Array.from({ length: n }, (_, i) => {
    const mid = (i + 0.5) * BAY.wide;
    return along === 'x' ? ([x + mid, z + BAY.deep / 2, stop > 0 ? 90 : 270] as const) : ([x + BAY.deep / 2, z + mid, stop > 0 ? 0 : 180] as const);
  }),
);

/** Behind the pavement a driveway comes down to the ground of the streets. */
const RAMP_M = 3;

/** Low walls with a coping, on the ground of the streets. */
const WALLS: readonly Place[] = [
  [33.2, 74.4, 26.7, 26.95],
  [83.6, 99.4, 26.7, 26.95],
  [-60.6, -49.4, 33.85, 34.1],
  [-69.2, -43.4, -28.4, -28.15],
  [-26, -1.2, -28.4, -28.15],
];
const WALL_Y = PAVEMENT_Y + 0.55;

/** Troughs as those beside the cycle lane, before the fronts of the houses: from … to, how far apart, z. */
const PLANTERS: readonly Spot[] = [
  ...alongX(-99.5, -91, 4.5, 31.3),
  ...alongX(-79, -64, 5, 31),
  ...alongX(-45, 28, 6, 31.8),
  ...alongX(-143, -138.5, 4.5, 40.8),
  ...alongX(-134, -129.5, 4.5, 37.9),
  ...alongX(-125, -120, 5, 34.2),
  ...alongX(-246, -214, 8, 56),
  ...alongX(-192, -165, 8, 56),
  ...alongX(-284, -263, 7, 50.6),
  ...alongX(1.4, 20, 6.2, -28.4),
  [-41.2, -30.6],
  [-28.2, -30.6],
];
const PLANTER_M = 2.4;

/** Each comes to stand up to a metre beside its place. */
const TREES: readonly Spot[] = [
  ...alongX(-283, -265, 9, 36.5),
  ...alongX(-238, -169, 11.5, 34.2),
  [-226.95, 48],
  [-179.45, 48],
  ...alongX(-149, -125, 12, 30.6),
  ...alongZ(-113.4, 34, 92, 9.6),
  [-57, 40],
  [-53, 46.5],
  ...alongZ(-55, 63, 91, 9.3),
  ...alongX(37.5, 69, 10.5, 29.6),
  ...alongX(41.5, 70, 9.5, 51),
  [41, 76],
  [53, 80],
  [64, 75.5],
  [70, 87],
  [46, 89.5],
  [58, 92],
  ...alongZ(87.2, 33, 90, 11.4),
  [95.8, 31.6],
  ...alongX(-250, -234, 8, -31),
  ...alongZ(-116.05, -82, -50, 10.6),
  [-111.9, -66.25],
  [-114, -37],
  [-99, -36.5],
  [-90, -41],
  [-97.5, -49],
  [-88.6, -55],
  [-98.5, -63],
  [-90.5, -72],
  [-77, -35],
  [-64, -40],
  [-55, -44.4],
  [-49.4, -36.5],
  [-20.6, -42.6],
  [-12.6, -36.8],
  [-5.4, -43.6],
  ...alongZ(4, -48.4, -33.2, 7.6),
  ...alongZ(17.2, -48.4, -33.2, 7.6),
  [21.4, -62.4],
  [30.4, -65.4],
  [40.4, -61.8],
  [24.4, -74],
  [35, -77],
  [42.4, -71.6],
  ...alongZ(64.6, -78, -49, 9.7),
  [59, -36.8],
  [77, -36],
  [87.4, -36.4],
  ...alongZ(25.6, -95, -190, 15.8),
  ...alongZ(39.9, -101, -165, 16),
  [-40, -101],
  [-61, -109],
  [-83, -99],
  [-46, -131],
  [51, -97],
  [48.5, -134],
];

/** Rows of low bushes: from … to, how far apart, and the colour of their leaves; in some every third one is in flower. */
const BUSHES: readonly { row: readonly Spot[]; color: string; flower?: string }[] = [
  { row: alongX(34.4, 71.4, 1.35, 28.3), color: '#7F9440' },
  { row: alongX(34.9, 71.2, 1.35, 30.8), color: '#6E8A45', flower: '#A23C74' },
  { row: alongX(38, 73.6, 1.35, 50.4), color: '#6E8A45' },
  { row: alongX(38.4, 73.4, 1.35, 51.7), color: '#7F9440' },
  { row: alongZ(-115.3, 30.8, 94.6, 1.5), color: '#6E8A45' },
  { row: alongZ(-111.6, 31, 94.4, 1.5), color: '#7F9440' },
  { row: alongZ(-116.05, -85, -47.4, 1.4), color: '#6E8A45' },
  { row: alongX(-248.4, -164.4, 1.5, 36.9), color: '#7F9440', flower: '#B9584A' },
];

/** Lamps for people on foot. */
export const LANTERNS: readonly Spot[] = [
  ...alongX(-243.6, -175, 23, 36.6),
  [-212.2, 51.8],
  [-194.4, 51.8],
  ...alongZ(-110.95, 38.8, 86.8, 19.2),
  [46.2, 51],
  [65.2, 51],
  [84.4, 41],
  [84.4, 64],
  [-103, -42],
  [-103, -64],
  [-42.5, -28.1],
  [-26.9, -28.1],
  [10.6, -36.6],
  [10.6, -46.6],
  [44.8, -66.4],
  [28, -103],
  [37.6, -117],
  [28, -134.5],
];

/** The hut of a guard beside the lane into the yard, and the posts of its two bars: x, and to which side the bar reaches. */
const HUT = { x: [73.1, 74.7], z: [28.5, 30.1] } as const;
const BARS = { z: 31.2, posts: [[75.2, 1], [82.8, -1]], long: 3.5 } as const;

const raised = [...LAWNS, ...TERRACES];

/** Height of what lies under a place, over the ground of the streets: of the street over the station, of all that is raised beside it and of the island round the pond. */
export function heightAt(x: number, z: number): number {
  if (Math.hypot(x - ISLAND.x, z - ISLAND.z) < ISLAND.r) return ISLAND_Y;
  const edge = WALKS[z < 0 ? 0 : 1];
  const out = Math.abs(z) - Math.abs(edge);
  if (out <= 0) return groundAt(x, z);
  if (COURTS.some((at) => inRect(rect(at), x, z))) return PAVEMENT_Y;
  if (raised.some((at) => inRect(rect(at), x, z))) return RAISED_Y;
  return out < RAMP_M && GATES.some((gate) => Math.sign(z) === gate.side && Math.abs(x - gate.x) < gate.half) ? PAVEMENT_Y * (1 - out / RAMP_M) : 0;
}

const lay = (color: string, surface: Flat['surface'], y: number) => (at: Place): Flat => ({ color, surface, rings: [box(rect(at))], y: () => y });

/** Decks and paint, in the order they are painted: what lies lower than the street comes before it, or it would cover the edge of the pavement. */
export function forecourtFlats(): { low: Flat[]; high: Flat[] } {
  const within = ([x0, x1, z0, z1]: Place): Place => [x0 + KERB_M, x1 - KERB_M, z0 + KERB_M, z1 - KERB_M];
  const line = lay(PAINT, SURFACE.paint, 0);
  const lines = ROWS.flatMap(({ from: [x, z], along, n }) =>
    Array.from({ length: n + 1 }, (_, i): Place => (along === 'x' ? [x + i * BAY.wide - 0.05, x + i * BAY.wide + 0.05, z + 0.1, z + BAY.deep - 0.1] : [x + 0.1, x + BAY.deep - 0.1, z + i * BAY.wide - 0.05, z + i * BAY.wide + 0.05])),
  );
  const ramps = GATES.map(({ side, x, half }): Flat => {
    const edge = WALKS[side < 0 ? 0 : 1];
    const z = [edge, edge + side * RAMP_M].sort((a, b) => a - b) as [number, number];
    return { color: ASPHALT, surface: SURFACE.asphalt, rings: [box({ x: [x - half, x + half], z })], y: (_, at) => PAVEMENT_Y * (1 - Math.abs(at - edge) / RAMP_M) };
  });
  return {
    low: [
      ...PAVED.map(lay('#6B645C', SURFACE.slabs, 0)),
      ...LANES.map(lay(ASPHALT, SURFACE.asphalt, 0)),
      ...lines.map(line),
      ...LAWNS.map(within).map(lay(GRASS, SURFACE.grass, RAISED_Y)),
      ...TERRACES.map(within).map(lay('#6B645C', SURFACE.slabs, RAISED_Y)),
      ...ramps,
    ],
    high: COURTS.map(lay(PAVING, SURFACE.slabs, PAVEMENT_Y)),
  };
}

/** A block with a top at one height. */
const slab = (s: Solid, [x0, x1, z0, z1]: Place, low: number, high: number, color: string): Solid => s.block([[x0, high, z1], [x1, high, z1], [x1, high, z0], [x0, high, z0]], low, color, SHINE.stone);

/** The hut and the two bars, which are down. */
function gate(s: Solid, glass: Solid): void {
  const { x: [x0, x1], z: [z0, z1] } = HUT;
  s.box([x0, 0, z0], [x1, 1, z1], '#A9A69C', SHINE.stone)
    .box([x0 - 0.3, 2.3, z0 - 0.3], [x1 + 0.3, 2.44, z1 + 0.3], '#5E6469', SHINE.steel)
    .box([x0 + 0.5, 2.27, z0 + 0.6], [x1 - 0.5, 2.3, z1 - 0.6], '#FFD9A6', SHINE.night);
  for (const x of [x0 + 0.04, x1 - 0.04]) for (const z of [z0 + 0.04, z1 - 0.04]) s.box([x - 0.04, 1, z - 0.04], [x + 0.04, 2.3, z + 0.04], '#2F343A', SHINE.steel);
  for (const x of [x0 + 0.03, x1 - 0.05]) glass.box([x, 1, z0 + 0.08], [x + 0.02, 2.3, z1 - 0.08], '#A9C3C6');
  for (const z of [z0 + 0.03, z1 - 0.05]) glass.box([x0 + 0.08, 1, z], [x1 - 0.08, 2.3, z + 0.02], '#A9C3C6');
  const { z, posts, long } = BARS;
  for (const [x, way] of posts) {
    s.box([x - 0.16, 0, z - 0.16], [x + 0.16, 1.05, z + 0.16], '#C9A227', SHINE.steel);
    for (let i = 0; i < 7; i++) {
      const [a, b] = [x + way * (0.16 + (long * i) / 7), x + way * (0.16 + (long * (i + 1)) / 7)];
      s.box([Math.min(a, b), 0.86, z - 0.03], [Math.max(a, b), 0.96, z + 0.03], i % 2 ? '#B23A2C' : '#DAD8D0', SHINE.steel);
    }
  }
}

/** What stands up from all this but plants and lamps. `light`: for a phone, longer stones and fewer of everything. `next` as in `createStreetObjects`. Where the leaves in the planters are. */
export async function forecourtSolids(s: Solid, glass: Solid, light: boolean, next: () => Promise<void>): Promise<Matrix4[]> {
  for (const at of COURTS) slab(s, at, -0.05, PAVEMENT_Y - 0.01, STONE);
  for (const [x0, x1, z0, z1] of raised) {
    // Longer behind the houses, where nobody comes near.
    kerb(s, [[x0, z1], [x1, z1], [x1, z0], [x0, z0]], -0.05, () => RAISED_Y + 0.03, { colors: [STONE], piece: (light ? 3 : 1) * (z1 < -90 ? 8 : 2) });
  }
  await next();
  for (const { side, x, half } of GATES) {
    const edge = WALKS[side < 0 ? 0 : 1];
    for (const [a, b] of [[x - half - 0.2, x - half], [x + half, x + half + 0.2]] as const) {
      const [near, far] = [edge, edge + side * RAMP_M];
      const [z0, z1] = [Math.min(near, far), Math.max(near, far)];
      const high = (z: number): number => 0.04 + PAVEMENT_Y * (1 - Math.abs(z - edge) / RAMP_M);
      s.block([[a, high(z1), z1], [b, high(z1), z1], [b, high(z0), z0], [a, high(z0), z0]], -0.05, STONE, SHINE.stone);
    }
  }
  for (const [x0, x1, z0, z1] of WALLS) {
    slab(s, [x0, x1, z0, z1], 0, WALL_Y, '#A5A299');
    slab(s, [x0 - 0.05, x1 + 0.05, z0 - 0.05, z1 + 0.05], WALL_Y, WALL_Y + 0.07, STONE);
  }
  if (!light) {
    for (const { from: [x, z], along, n, stop } of ROWS) {
      for (let i = 0; i < n; i++) {
        const [mid, deep] = [(i + 0.5) * BAY.wide + 0.06 * uneven(i + x), stop > 0 ? BAY.deep - 0.75 : 0.6];
        slab(s, along === 'x' ? [x + mid - 0.8, x + mid + 0.8, z + deep, z + deep + 0.15] : [x + deep, x + deep + 0.15, z + mid - 0.8, z + mid + 0.8], 0, 0.1, '#A8A59B');
      }
    }
  }
  gate(s, glass);
  await next();
  return PLANTERS.filter((_, i) => !light || i % 2 === 0).map(([x, z], i) => {
    const at: P3 = [x, heightAt(x, z), z];
    planter(s, at, PLANTER_M, i + 900);
    return plantIn(at, i + 900);
  });
}

/** Where trees stand; on a phone those in the paving, whose soil one sees (`pits`), and every second one of the others. */
export const forecourtTrees = (light: boolean): Spot[] =>
  TREES.map(([x, z], i): Spot => [x + 1.4 * uneven(i, 1), z + 1.4 * uneven(i, 2)]).filter(([x, z], i) => !light || i % 2 === 0 || heightAt(x, z) === PAVEMENT_Y);

/** Half the side of the square of soil round a tree that stands in paving, and of the frame round that. */
const PIT_M = [0.62, 0.72] as const;
/** One round each tree that has the room for it on the pavements or on what is paved behind them. */
export function pits(trees: readonly Spot[]): Flat[] {
  const square = ([x, z]: Spot, half: number): Place => [x - half, x + half, z - half, z + half];
  const paved = trees.filter((at) => box(rect(square(at, PIT_M[1]))).every(({ x, y }) => heightAt(x, -y) === PAVEMENT_Y));
  return paved.flatMap((at) => [lay(STONE, SURFACE.plain, PAVEMENT_Y)(square(at, PIT_M[1])), lay('#3E3526', SURFACE.grass, PAVEMENT_Y)(square(at, PIT_M[0]))]);
}

export function forecourtBushes(light: boolean): { at: P3; color: string; size: number }[] {
  return BUSHES.flatMap(({ row, color, flower = color }, k) =>
    row.filter((_, i) => !light || i % 2 === 0).map(([x, z], i) => ({ at: [x + 0.3 * uneven(i + 97 * k, 1), heightAt(x, z), z + 0.3 * uneven(i + 97 * k, 2)] as P3, color: i % 3 === 1 ? flower : color, size: 1.25 + 0.3 * uneven(i + 97 * k, 3) })),
  );
}
