import { BufferGeometry, Float32BufferAttribute } from 'three';
import { WELLS } from '../scene/layout';
import { TACTILE, type Box, type Furnishing } from './furniture';
import { SHINE, Solid, type P3 } from './solid';
import { CROSSING, ROAD } from './thamrin';

// The bus station in the middle of the road as it stood in 2025, measured in free photos of Wikimedia Commons: places +-4 m,
// heights +-0.5 m. Metres over the road and from its middle line; x is the x of the scene.
const MIDDLE_Z = -0.4;
const PLATFORM = 1.1;
const CEILING = 5.1;
const DECK = 7.7;
/** Half the width of the round edge from middle to middle, and its radius. */
const HALF = 6.03;
const ROUND = 0.47;
/** The lower walls: half their width at the foot, and how far up they reach from there. */
const FOOT = 2.25;
const RISE = DECK - 0.9 - PLATFORM;
/** Half the width of the ramps, and the house of Entrance C, to which the way north leads: its near end, floor and walls, as `entranceHouses.ts` builds it. */
const RAMP = 1.75;
const WELL_C = WELLS[3]!;
const TO_C = { x: WELL_C.x[0] - 0.36, y: 0.8 - ROAD.y, west: WELL_C.z[0] - 0.3 - MIDDLE_Z, east: WELL_C.z[1] + 0.2 - MIDDLE_Z };

/** The edge seen from above: the round nose in the north, the straight side, the bend in the south, the bridge to the round deck. */
const NOSE = { x: -163, length: 10.53, along: 14 };
const TAIL = { x: -282, length: 8, along: 9.5 };
const BRIDGE = 1.53;
const POD = { x: -305.9, radius: 3.9 };
const STRAIGHT = NOSE.along + NOSE.x - TAIL.x;
const BEND = STRAIGHT + TAIL.along;
const POD_AT = BEND + TAIL.x - TAIL.length - POD.x - Math.sqrt(POD.radius ** 2 - BRIDGE ** 2);
/** How far along the edge a place on the straight side is. */
const alongAt = (x: number): number => NOSE.along + NOSE.x - x;

/** Arches through both walls, from x to x, and the height of their tops: buses stop at the first three, people cross the road through the last. */
export const ARCHES = [[-278, -265, 4.4], [-251, -239, 4.4], [-230, -212, 4.7], [-203, -178, 5]] as const;
/** Half an arch, open to Entrance C. */
const OPEN = [-163, -154] as const;

/** The two long shops on the upper floor: from x to x, their walls in the west and in the east from south to north. O: ribbed panel, W: window, G: glass to the floor. */
const SHOPS = [
  [-264, -234, 'OWOWOWOWOWOWOWOWOWOWO', 'OWOWOWOWOWOWOWOWOWOWO'],
  [-212, -178, 'OWOWOWOWOOOWOGGGGGGGGGG', 'OWOWOWOWOWOWOWOWOWOWOWO'],
] as const;
const SHOP = { half: 5.6, end: 3, wall: 2.8, roof: 3.4 };
/** So far the roof of a shop reaches out over its walls and over its round ends. */
const BRIM = { half: 0.15, end: 0.7 };
/** Where the decks between the shops lie under a light roof, along the edge; how far in its posts stand, how high they and its ridge are, and how far it reaches out over them. */
const CANOPIES = [[13, 24], [68.5, 79.5], [118.5, 138]] as const;
const CANOPY = { inset: 1.2, eaves: 3, ridge: 3.8, brim: 0.6 };
/** Glass and hand rails at the edge of the decks. */
const RAILING = 1.2;

const SILVER = ['#A0A2A3', '#969899'] as const;
const BELLY = '#74777A';
const PLINTH = '#B2B0A9';
const TILES = '#BDBAB0';
const BOARDS = '#6E4A3A';
const BRICK = ['#A8704E', '#9C6747'] as const;
const WHITE = '#DDDEDC';
const ROOF = '#B7B8B4';
const STEEL = '#8C9196';
const PANE = '#5F7274';
const MILKY = '#B4C6C1';
const CLEAR = '#A9C3C6';
const WARM = '#FFD9A6';

/** A place on the edge, `along` metres from its northern tip: below zero in the west, above in the east. `inset`: that much farther in. */
function edge(along: number, inset = 0): [x: number, z: number] {
  const a = Math.abs(along);
  const side = Math.sign(along);
  const half = HALF - inset;
  if (a <= NOSE.along) {
    const turn = (a / NOSE.along) * (Math.PI / 2);
    return [NOSE.x + Math.cos(turn) * (NOSE.length - inset), Math.sin(turn) * half * side];
  }
  if (a <= STRAIGHT) return [NOSE.x + NOSE.along - a, half * side];
  const turn = (Math.min(1, (a - STRAIGHT) / TAIL.along) * Math.PI) / 3;
  const bridge = BRIDGE - Math.min(0, inset);
  return [TAIL.x - (Math.sin(turn) / Math.sin(Math.PI / 3)) * (TAIL.length - inset) - Math.max(0, a - BEND), (bridge + (2 * Math.cos(turn) - 1) * (half - bridge)) * side];
}

/** A place on the hull, which leans out from the foot of the walls (0) to under the edge (1). */
function hull(along: number, up: number): P3 {
  const turn = (up * Math.PI) / 2;
  const [x, z] = edge(along, (HALF - FOOT) * (1 - (1 - Math.cos(turn)) ** 1.5));
  return [x, PLATFORM + Math.sin(turn) * RISE, z];
}

/** From x to x, as wide on both sides, and up to so many metres over the upper floor. */
function boxOf(x0: number, x1: number, half: number, high: number): Box {
  return { x: [x0, x1], z: [MIDDLE_Z - half, MIDDLE_Z + half], top: ROAD.y + DECK + high };
}

/** How far up the hull a height is. */
const upAt = (y: number): number => (Math.asin((y - PLATFORM) / RISE) * 2) / Math.PI;

/** Round ends and straight sides from x to x, against the clock from above: along the east side to the north, back along the west. */
function oval(x0: number, x1: number, half: number, end: number): [x: number, z: number][] {
  const quarter = [90, 72, 54, 36, 18, 0].map((degrees) => (degrees * Math.PI) / 180);
  const east = [...quarter.map((a): [number, number] => [x0 - Math.sin(a) * end, Math.cos(a) * half]), ...[...quarter].reverse().map((a): [number, number] => [x1 + Math.sin(a) * end, Math.cos(a) * half])];
  return [...east, ...[...east].reverse().map(([x, z]): [number, number] => [x, -z])];
}

export const SHOP_BOXES = SHOPS.map(([x0, x1]) => boxOf(x0 - SHOP.end - BRIM.end, x1 + SHOP.end + BRIM.end, SHOP.half + BRIM.half, SHOP.roof));
/** The room that it takes: up to the railing of the round deck and of the upper floor, the shops on that, and up to the light roofs between them. Under its edge and in its arches there is air. */
export const STATION_BOXES: readonly Box[] = [
  boxOf(POD.x - POD.radius - 1.1 * ROUND, TAIL.x - TAIL.length, POD.radius + 1.1 * ROUND, RAILING),
  boxOf(TAIL.x - TAIL.length - ROUND, NOSE.x + NOSE.length + ROUND, HALF + ROUND, RAILING),
  ...SHOP_BOXES,
  ...CANOPIES.map(([from, to]) => boxOf(edge(to, CANOPY.inset)[0], edge(from, CANOPY.inset)[0], HALF - CANOPY.inset + CANOPY.brim, CANOPY.ridge + 0.02)),
];

const UP: P3 = [0, 1, 0];

/** Lit as one round face. Seen from its front the points of a row go to the right, the rows upwards. */
function sheet(...rows: (readonly P3[])[]): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(rows.flat(2), 3));
  const n = rows[0]!.length;
  const index: number[] = [];
  for (let r = n; r < n * rows.length; r += n) for (let i = r + 1; i < r + n; i++) index.push(i - n - 1, i - n, i, i - n - 1, i, i - 1);
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** A standing band between two places, to be seen from both sides; `thick`: from one face to the other. */
function band(solid: Solid, a: P3, b: P3, low: number, high: number, color: string, thick = 0): void {
  for (const [p, q] of [[a, b], [b, a]] as const) {
    const off = thick / 2 / Math.hypot(q[0] - p[0], q[2] - p[2]);
    const at = ([x, y, z]: P3, up: number): P3 => [x + (p[2] - q[2]) * off, y + up, z + (q[0] - p[0]) * off];
    solid.quad(at(p, low), at(q, low), at(q, high), at(p, high), color);
  }
}

/** Flat along x and of one width: from x, y to x, y, down to `low`. */
function slab(solid: Solid, [x0, y0]: readonly [number, number], [x1, y1]: readonly [number, number], [west, east]: readonly [number, number], low: number, color: string): void {
  solid.block([[x0, y0, east], [x1, y1, east], [x1, y1, west], [x0, y0, west]], low, color);
}

/** What is left of a flat piece where `inside` is not below zero; whatever its corners hold is mixed along the cut. */
const cut = (piece: readonly number[][], inside: (p: number[]) => number): number[][] =>
  piece.flatMap((p, i) => {
    const q = piece[(i + 1) % piece.length]!;
    const [a, b] = [inside(p), inside(q)];
    const crossed = a * b < 0 ? [p.map((n, k) => n + ((q[k]! - n) * a) / (a - b))] : [];
    return a >= 0 ? [p, ...crossed] : crossed;
  });

/** The lower end of the walls in straight pieces from south to north: x, height, x, height. */
const SILL = (() => {
  const arch = (from: number, to: number, top: number) => (_: unknown, i: number): [number, number] => [from + ((to - from) * i) / 12, PLATFORM + (top - PLATFORM) * (1 - Math.abs(i / 6 - 1) ** 2.2)];
  const line: [number, number][] = [
    [-400, PLATFORM],
    ...ARCHES.flatMap(([from, to, top]) => Array.from({ length: 13 }, arch(from, to, top))),
    ...Array.from({ length: 7 }, arch(OPEN[0], 2 * OPEN[1] - OPEN[0], CEILING)),
    [0, CEILING],
  ];
  return line.slice(1).map((to, i) => [...line[i]!, ...to] as const);
})();

/** The leaning walls of punched metal, cut off along the arches; under the ceiling they show from inside too. */
function skin(solid: Solid): void {
  const [around, rows] = [116, 8];
  // x, y, z, which way it faces, and what its colour holds: the place in diamonds of 1.15 by 0.62 m, darker under the deck.
  const at = (i: number, j: number): number[] => {
    const [along, up] = [((2 * i) / around - 1) * BEND, j / rows];
    const [right, high] = [[hull(along - 0.05, up), hull(along + 0.05, up)], [hull(along, up + 0.01), hull(along, up - 0.01)]].map(([to, from]) => to!.map((n, k) => n - from![k]!));
    const [[a, b, c], [d, e, f]] = [right as [number, number, number], high as [number, number, number]];
    const normal = [b * f - c * e, c * d - a * f, a * e - b * d];
    const length = Math.hypot(...normal);
    return [...hull(along, up), ...normal.map((n) => n / length), along / 1.15, up * 13, 1 - 0.35 * up ** 2];
  };
  const [position, normal, color, index]: number[][] = [[], [], [], []];
  const piece = (corners: readonly number[][], out: 1 | -1): void => {
    const first = position!.length / 3;
    for (const p of corners) {
      position!.push(...p.slice(0, 3));
      normal!.push(...p.slice(3, 6).map((n) => n * out));
      color!.push(...p.slice(6));
    }
    for (let k = 1; k + 1 < corners.length; k++) index!.push(first, first + k, first + k + 1);
  };
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < around; i++) {
      const whole = [at(i + 1, j), at(i, j), at(i, j + 1), at(i + 1, j + 1)];
      const xs = whole.map((p) => p[0]!);
      const low = Math.min(...whole.map((p) => p[1]!));
      const near = SILL.filter(([x0, , x1]) => x1 > Math.min(...xs) && x0 < Math.max(...xs));
      const clear = near.every(([, y0, , y1]) => low >= Math.max(y0, y1));
      for (const part of clear ? [whole] : near.map(([x0, y0, x1, y1]) => cut(cut(cut(whole, ([x]) => x! - x0), ([x]) => x1 - x!), ([x, y]) => y! - y0 - ((x! - x0) / (x1 - x0)) * (y1 - y0)))) {
        piece(part, 1);
        if (low < CEILING) piece([...part].reverse(), -1);
      }
    }
  }
  const sheets = new BufferGeometry();
  sheets.setAttribute('position', new Float32BufferAttribute(position!, 3));
  sheets.setAttribute('normal', new Float32BufferAttribute(normal!, 3));
  sheets.setIndex(index!);
  solid.add(sheets, color!, SHINE.metal);
  // The walls are 0.3 m thick: it shows in the arches.
  for (const [x0, y0, x1, y1] of SILL) {
    if (x1 > OPEN[0] || Math.max(y0, y1) === PLATFORM) continue;
    for (const [side, xa, ya, xb, yb] of [[-1, x0, y0, x1, y1], [1, x1, y1, x0, y0]] as const) {
      const [a, b] = [hull(side * alongAt(xa), upAt(ya)), hull(side * alongAt(xb), upAt(yb))];
      solid.quad(a, b, [b[0], b[1], b[2] - side * 0.3], [a[0], a[1], a[2] - side * 0.3], BELLY);
    }
  }
}

/** The round silver edge in pieces, along the deck and the bridge. */
function rim(solid: Solid): void {
  const pieces = Math.round((2 * POD_AT) / 2.4);
  const step = (2 * POD_AT) / pieces;
  for (let i = 0; i < pieces; i++) {
    const rows = [-100, -50, 0, 50, 100].map((degrees) => {
      const a = (degrees * Math.PI) / 180;
      return [(i + 1) * step - POD_AT, i * step - POD_AT].map((along): P3 => {
        const [x, z] = edge(along, -ROUND * Math.cos(a));
        return [x, DECK - ROUND + ROUND * Math.sin(a), z];
      });
    });
    solid.add(sheet(...rows), SILVER[i % 2]!);
  }
}

/** Glass between steel posts, with two hand rails. */
function railing(solid: Solid, glass: Solid, line: readonly P3[]): void {
  line.forEach((a, i) => {
    solid.box([a[0] - 0.03, a[1], a[2] - 0.03], [a[0] + 0.03, a[1] + 1.1, a[2] + 0.03], STEEL);
    const b = line[i + 1];
    if (!b) return;
    band(glass, a, b, 0.08, RAILING, CLEAR);
    band(solid, a, b, 0.5, 0.55, STEEL, 0.05);
    band(solid, a, b, 1, 1.07, STEEL, 0.05);
  });
}

/** Points between two places along the edge, one about every 2.3 m. */
function alongEdge(from: number, to: number, inset: number): P3[] {
  const count = Math.ceil(Math.abs(to - from) / 2.3);
  return Array.from({ length: count + 1 }, (_, i) => {
    const [x, z] = edge(from + ((to - from) * i) / count, inset);
    return [x, DECK, z];
  });
}

/** The round deck that looks at the fountain: a flat bowl on one column. */
function pod(solid: Solid, glass: Solid): void {
  const ring = (r: number, y: number, sides = 32): P3[] =>
    Array.from({ length: sides + 1 }, (_, i) => [POD.x + Math.cos((i / sides) * Math.PI * 2) * r, y, -Math.sin((i / sides) * Math.PI * 2) * r]);
  const { radius: r } = POD;
  solid.add(sheet(...[-90, -45, 0, 45, 90].map((degrees) => ring(r + ROUND * 1.1 * Math.cos((degrees * Math.PI) / 180), DECK - 0.55 + 0.55 * Math.sin((degrees * Math.PI) / 180)))), SILVER[0]);
  solid.add(sheet(ring(2.2, DECK - 3), ring(r, DECK - 1.1)), BELLY).add(sheet(ring(0.01, DECK - 3), ring(2.2, DECK - 3)), BELLY);
  solid.add(sheet(ring(r, DECK), ring(0.01, DECK)), BOARDS).add(sheet(ring(0.21, -0.2, 12), ring(0.21, DECK - 3, 12)), WHITE);
  const x = edge(POD_AT)[0];
  railing(solid, glass, [[x, DECK, -BRIDGE], ...ring(r - 0.1, DECK, 12).slice(1, -1), [x, DECK, BRIDGE]]);
}

/** A shop with a flat roof that reaches out over its round ends. */
function shop(solid: Solid, [x0, x1, west, east]: (typeof SHOPS)[number]): void {
  const { half, end, wall, roof } = SHOP;
  const [out, inner] = [oval(x0, x1, half + BRIM.half, end + BRIM.end), oval(x0, x1, half, end)];
  out.forEach(([x, z], i) => {
    const [[xb, zb], [xc, zc], [xd, zd]] = [out[(i + 1) % out.length]!, inner[(i + 1) % out.length]!, inner[i]!];
    solid.piece([x, DECK + wall, z], [xb, DECK + wall, zb], [xb, DECK + roof, zb], [x, DECK + roof, z], WHITE);
    solid.piece([xb, DECK + wall, zb], [x, DECK + wall, z], [xd, DECK + wall, zd], [xc, DECK + wall, zc], WHITE);
    if (i < out.length / 2 - 1) solid.piece([x, DECK + roof, z], [xb, DECK + roof, zb], [xb, DECK + roof, -zb], [x, DECK + roof, -z], ROOF);
    if (Math.abs(xc - xd) < end) solid.piece([xd, DECK, zd], [xc, DECK, zc], [xc, DECK + wall, zc], [xd, DECK + wall, zd], MILKY);
  });
  for (const [bays, side] of [[west, -1], [east, 1]] as const) {
    const bay = (x1 - x0) / bays.length;
    // From the outside to the right on both sides of the building.
    const pane = (from: number, to: number, low: number, high: number, out = 0): [P3, P3, P3, P3] => {
      const [a, b] = side > 0 ? [from, to] : [to, from];
      const z = side * (half + out);
      return [[a, DECK + low, z], [b, DECK + low, z], [b, DECK + high, z], [a, DECK + high, z]];
    };
    [...bays].forEach((kind, i) => {
      const x = x0 + i * bay;
      if (kind === 'O') {
        for (let k = 0; k < 4; k++) solid.quad(...pane(x + (k * bay) / 4, x + ((k + 1) * bay) / 4, 0, wall), BRICK[k % 2]!);
        return;
      }
      const sill = kind === 'G' ? 1.9 : 1.8;
      const [a, b, c, d] = pane(x, x + bay, sill, wall);
      solid.quad(...pane(x, x + bay, 0, sill), kind === 'G' ? '#82979A' : MILKY).add(sheet([a, b], [d, c]), PANE, SHINE.night);
      solid.quad(...pane(x, x + bay, sill - 0.03, sill + 0.04, 0.04), WHITE).quad(...pane(x - 0.035, x + 0.035, 0, wall, 0.04), WHITE);
    });
  }
}

/** A thin milky roof on white posts between two places along the edge, highest over the middle. */
function canopy(solid: Solid, lamps: P3[], from: number, to: number): void {
  const bays = Math.round((to - from) / 3);
  const line = Array.from({ length: bays + 1 }, (_, i) => edge(from + ((to - from) * i) / bays, CANOPY.inset));
  const [eaves, ridge] = [DECK + CANOPY.eaves, DECK + CANOPY.ridge];
  line.forEach(([x, z], i) => {
    for (const side of [z, -z]) {
      solid.tube([x, DECK, side], [x, eaves, side], 0.08, 0.08, 5, WHITE);
      band(solid, [x, eaves, side], [x, ridge, 0], -0.16, 0, WHITE);
    }
    const next = line[i + 1];
    if (!next) return;
    const [xb, zb] = next;
    for (const side of [1, -1]) {
      band(solid, [x, eaves, side * z], [xb, eaves, side * zb], -0.16, 0, WHITE);
      const [a, b, c, d]: P3[] = [[xb, eaves - 0.06, side * (zb + CANOPY.brim)], [x, eaves - 0.06, side * (z + CANOPY.brim)], [x, ridge + 0.02, 0], [xb, ridge + 0.02, 0]];
      for (const face of [[a, b, c, d], [d, c, b, a]] as const) solid.quad(face[0]!, face[1]!, face[2]!, face[3]!, '#C6D0CC');
    }
    solid.add(sheet([[xb, ridge - 0.2, -0.1], [x, ridge - 0.2, -0.1]], [[xb, ridge - 0.2, 0.1], [x, ridge - 0.2, 0.1]]), WARM, SHINE.night);
    if (i % 2) lamps.push([x, DECK, 0]);
  });
}

/** Everything under the upper floor: platform, ramps, gates, lift, escalator and stair. */
function lowerFloor(solid: Solid, glass: Solid, foot: number): void {
  const [south, north] = [CROSSING.x - CROSSING.half, CROSSING.x + CROSSING.half];
  const both = [-1, 1] as const;
  // Bus side, south of the crossing.
  slab(solid, [-286.2, PLATFORM], [south - 8, PLATFORM], [-FOOT, FOOT], -0.2, PLINTH);
  slab(solid, [south - 8, PLATFORM], [south - 0.2, foot], [-RAMP, RAMP], -0.2, PLINTH);
  slab(solid, [south - 0.2, foot], [south + 0.6, 0.01], [-RAMP, RAMP], -0.2, PLINTH);
  slab(solid, [-284, PLATFORM + 0.012], [south - 9, PLATFORM + 0.012], [-0.95, -0.65], PLATFORM, TACTILE);
  // The way to Entrance C, between the feet of the walls.
  slab(solid, [north - 0.6, 0.01], [north + 0.2, foot], [-RAMP, RAMP], -0.2, PLINTH);
  slab(solid, [north + 0.2, foot], [north + 5, TO_C.y], [-RAMP, RAMP], -0.2, PLINTH);
  slab(solid, [north + 5, TO_C.y], [OPEN[0], TO_C.y], [-1.95, 1.95], -0.2, PLINTH);
  for (const z of both) slab(solid, [-178, PLATFORM], [OPEN[0], PLATFORM], z < 0 ? [-FOOT, -1.95] : [1.95, FOOT], -0.2, PLINTH);
  for (const z of both) {
    const ramp = z * (RAMP - 0.05);
    railing(solid, glass, [[south - 0.6, foot, ramp], [south - 4.2, (foot + PLATFORM) / 2, ramp], [south - 8, PLATFORM, ramp]]);
    railing(solid, glass, [[north + 0.6, foot, ramp], [north + 5, TO_C.y, ramp], [-178, TO_C.y, ramp]]);
    // In the arches where the buses stop: glass, and in each two doors at half height.
    for (const [from, to] of ARCHES.slice(0, 3)) {
      const middle = (from + to) / 2;
      railing(solid, glass, [from + 1.2, middle - 3, middle, middle + 3, to - 1.2].map((x) => [x, PLATFORM, z * 2.1]));
      for (const x of [middle - 3, middle + 1.2]) solid.box([x, PLATFORM, z * 2.1 - 0.09], [x + 1.8, PLATFORM + 1.3, z * 2.1 + 0.09], '#6A6F73');
    }
  }
  // Ticket gates at the head of the ramp, behind the lift.
  for (const z of [-1.5, -0.5, 0.5, 1.5]) solid.box([south - 9.4, PLATFORM, z - 0.11], [south - 8.1, PLATFORM + 1, z + 0.11], STEEL);
  for (const x of [-196, -193.2]) for (const z of [0.1, 1.6]) solid.box([x, 0, z], [x + 0.14, CEILING, z + 0.14], WHITE);
  for (const y of [2.7, CEILING - 0.3]) solid.box([-196, y, 0.12], [-193.06, y + 0.12, 1.72], WHITE);
  glass.box([-195.9, 0.8, 0.16], [-193.2, CEILING, 1.68], CLEAR);
  // The escalator goes up to the south. In the middle, behind ribbed walls: the stair, and rooms.
  slab(solid, [-216.5, DECK], [-205, PLATFORM], [-1.9, -0.6], PLATFORM, STEEL);
  for (const [x0, ribs, west, east] of [[-228, 22, -0.55, 0.75], [-264.5, 26, -0.55, 0.55]] as const) {
    for (let i = 0; i < ribs; i++) slab(solid, [x0 + i / 2, CEILING], [x0 + (i + 1) / 2, CEILING], [west, east], PLATFORM, BRICK[i % 2]!);
  }

  // The glass link to Entrance C, below the nose in line with the stair; its floor goes on to the house there.
  const link = [[OPEN[0], -RAMP, RAMP], [TO_C.x - 3.5, TO_C.west, TO_C.east], [TO_C.x, TO_C.west, TO_C.east]] as const;
  link.forEach(([x, west, east], i) => {
    const next = link[i + 1];
    if (!next) return;
    solid.block([[x, TO_C.y, east + 0.15], [next[0], TO_C.y, next[2] + 0.15], [next[0], TO_C.y, next[1] - 0.15], [x, TO_C.y, west - 0.15]], -0.2, PLINTH);
    for (const z of [west, east]) solid.tube([x, TO_C.y, z], [x, CEILING - 0.7, z], 0.13, 0.13, 8, WHITE);
    for (const k of [1, 2] as const) band(glass, [x, TO_C.y, [west, east][k - 1]!], [next[0], TO_C.y, next[k]], 0, CEILING - TO_C.y - 0.8, CLEAR);
    solid.block([[x, CEILING - 0.6, east], [next[0], CEILING - 0.6, next[2]], [next[0], CEILING - 0.6, next[1]], [x, CEILING - 0.6, west]], CEILING - 0.8, STEEL);
    solid.quad([x, CEILING - 0.8, west], [next[0], CEILING - 0.8, next[1]], [next[0], CEILING - 0.8, next[2]], [x, CEILING - 0.8, east], WHITE);
  });
}

/** The bus station in the middle of the road; `ground`: the height of the median. */
export function busStation(ground: number): Furnishing {
  const solid = new Solid();
  const glass = new Solid();
  const lamps: P3[] = [];
  skin(solid);
  rim(solid);
  pod(solid, glass);
  lowerFloor(solid, glass, ground - ROAD.y + 0.03);
  for (const each of SHOPS) shop(solid, each);
  for (const [from, to] of CANOPIES) canopy(solid, lamps, from, to);

  // The upper floor and the ceiling under it, the wall that closes the south.
  const inside = upAt(CEILING);
  for (let i = 0; i < 40; i++) {
    const [a, b] = [(-BEND * (i + 1)) / 40, (-BEND * i) / 40];
    const [[x, z], [x1, z1]] = [edge(a), edge(b)];
    const [m, m1] = [Math.max(z, -2.4), Math.max(z1, -2.4)];
    solid.quad([x, DECK, m], [x1, DECK, m1], [x1, DECK, z1], [x, DECK, z], BOARDS, UP);
    solid.quad([x, DECK, -m], [x1, DECK, -m1], [x1, DECK, m1], [x, DECK, m], TILES, UP);
    solid.quad([x, DECK, -z], [x1, DECK, -z1], [x1, DECK, -m1], [x, DECK, -m], BOARDS, UP);
    const [[xc, , zc], [xd, , zd]] = [hull(a, inside), hull(b, inside)];
    solid.quad([xc, CEILING, zc], [xd, CEILING, zd], [xd, CEILING, -zd], [xc, CEILING, -zc], WHITE, [0, -1, 0]);
  }
  const end = Array.from({ length: 9 }, (_, i) => [hull(-BEND, i / 8), hull(BEND, i / 8)]);
  solid.add(sheet(...end), BELLY).add(sheet(...end.map((row) => [...row].reverse())), BELLY);
  // Warm light: diamonds of it along the ceiling, round lamps under the deck in groups of four.
  for (let x = -284; x < -160; x += 2.4) {
    if (x > CROSSING.x - 6 && x < CROSSING.x + 4) continue;
    const z = Math.round((x + 284) / 2.4) % 2 ? 1.2 : -1.2;
    for (const k of [z, -z]) solid.add(sheet([[x + 2.4, CEILING - 0.04, 0.07 - k], [x, CEILING - 0.04, k + 0.07]], [[x + 2.4, CEILING - 0.04, -k - 0.07], [x, CEILING - 0.04, k - 0.07]]), WARM, SHINE.night);
  }
  for (let i = 0; i < 40; i++) {
    if (i % 5 === 4) continue;
    for (const side of [-1, 1]) {
      const [x, y, z] = hull(side * (18 + i * 3), 0.82);
      solid.add(sheet([[x - 0.11, y - 0.07, z - 0.11], [x + 0.11, y - 0.07, z - 0.11]], [[x - 0.11, y - 0.07, z + 0.11], [x + 0.11, y - 0.07, z + 0.11]]), WARM, SHINE.night);
      if (i % 5 === 1) lamps.push([x, 0, z]);
    }
  }

  // The well of the stair, which goes down to the south.
  const [head, foot, right, left] = [-217, -228, -1.9, 0.75];
  slab(solid, [foot, DECK + 0.012], [head, DECK + 0.012], [right, left], DECK, '#2B2927');
  railing(solid, glass, [[head, right], [-222.5, right], [foot, right], [foot, left], [-222.5, left], [head, left]].map(([x, z]) => [x!, DECK, z!]));

  // The bridge, with a low white wall under it, and the railings of the open decks.
  const [bridge0, bridge1] = [edge(POD_AT)[0], edge(BEND)[0]];
  slab(solid, [bridge0, DECK], [bridge1, DECK], [-BRIDGE, BRIDGE], DECK - 0.9, BOARDS);
  const belly: [number, number][] = [[DECK - 0.9, BRIDGE], [DECK - 2, 1], [DECK - 2, -1], [DECK - 0.9, -BRIDGE]];
  belly.slice(1).forEach(([y1, z1], i) => {
    const [y0, z0] = belly[i]!;
    solid.quad([bridge1 + 3, y0, z0], [bridge0, y0, z0], [bridge0, y1, z1], [bridge1 + 3, y1, z1], BELLY);
  });
  solid.tube([-296, 0, 0], [-296, DECK - 2, 0], 0.18, 0.18, 12, WHITE).box([-299.5, -0.3, -1.45], [-291, 2.1, 1.45], '#D3D2CC');
  // They reach the straight walls of the shops, past their round ends.
  const [[south, middle0], [middle1, north]] = SHOPS;
  railing(solid, glass, alongEdge(-alongAt(north), alongAt(north), 0.3));
  for (const side of [-1, 1]) {
    railing(solid, glass, alongEdge(side * alongAt(middle1), side * alongAt(middle0), 0.3));
    railing(solid, glass, [...alongEdge(side * alongAt(south), side * BEND, 0.3), ...alongEdge(side * BEND, side * POD_AT, 0).slice(1)]);
  }

  const place = (part: Solid): Solid => new Solid().put(part, [0, ROAD.y, MIDDLE_Z]);
  return { solid: place(solid), glass: place(glass), lamps: lamps.map(([x, y, z]) => [x, y + ROAD.y, z + MIDDLE_Z]) };
}
