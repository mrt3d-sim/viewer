import { BufferGeometry, Color, Float32BufferAttribute } from 'three';
import { mulberry32 } from '../crowd/crowdMath';
import type { Furnishing } from './furniture';
import { Solid, type P3 } from './solid';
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
const RAMP = 1.75;

/** The edge seen from above: the round nose in the north, the straight side, the bend in the south, the bridge to the round deck. */
const NOSE = { x: -163, length: 10.53, along: 14 };
const TAIL = { x: -282, length: 8, along: 9.5 };
const BRIDGE = 1.53;
const POD = { x: -305.9, radius: 3.9 };
const STRAIGHT = NOSE.along + NOSE.x - TAIL.x;
const BEND = STRAIGHT + TAIL.along;
const POD_AT = BEND + TAIL.x - TAIL.length - POD.x - Math.sqrt(POD.radius ** 2 - BRIDGE ** 2);

/** Arches through both walls, from x to x, and the height of their tops: people cross the road through the fourth, and the last stays open to Entrance C. */
const ARCHES = [[-278, -265, 4.4], [-251, -239, 4.4], [-230, -212, 4.7], [-203, -178, 5], [-163, -145, 5]] as const;

/** On the upper floor, from x to x. */
const SHOPS = [[-266, -232], [-214, -176]] as const;

const SKIN = ['#8A867F', '#8A867F', '#A3A097', '#716E68'] as const;
const LINING = '#A3A19B';
const SILVER = ['#BCBEBF', '#B1B3B4'] as const;
const DARK = '#5C5E60';
const PLINTH = '#B2B0A9';
const FLOOR = '#99978F';
const BOARDS = '#6E4A3A';
const BRICK = '#B5673F';
const BAND = '#CFCFCB';
const WHITE = '#DDDEDC';
const MILKY = '#B4C6C1';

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

/** Round ends and straight sides between them, against the clock from above: from the south along the east side, back along the west. */
function oval(x0: number, x1: number, half: number): [x: number, z: number][] {
  const side = [...[90, 72, 54, 36, 18, 0].map((d) => [x0 + half, d, -1] as const), ...[0, 18, 36, 54, 72, 90].map((d) => [x1 - half, d, 1] as const)].map(
    ([x, d, end]): [number, number] => [x + Math.sin((d * Math.PI) / 180) * half * end, Math.cos((d * Math.PI) / 180) * half],
  );
  return [...side, ...side.toReversed().map(([x, z]): [number, number] => [x, -z])];
}

/** Upright faces along a closed line that goes against the clock from above. */
function fence(solid: Solid, line: readonly (readonly [number, number])[], low: number, high: number, color: (i: number) => string): void {
  line.forEach(([x, z], i) => {
    const [xb, zb] = line[(i + 1) % line.length]!;
    if (Math.hypot(xb - x, zb - z) > 0.01) solid.quad([x, low, z], [xb, low, zb], [xb, high, zb], [x, high, z], color(i));
  });
}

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

/** Faces from x to x between points [y, z]: they look west where the points go up, up where they go east, east where they go down. */
function bar(solid: Solid, x0: number, x1: number, points: readonly (readonly [number, number])[], color: string): void {
  points.slice(1).forEach(([y1, z1], i) => {
    const [y0, z0] = points[i]!;
    solid.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z1], [x1, y1, z1], color);
  });
}

/** What is left of a flat piece where `inside` is not below zero. */
const cut = (piece: readonly P3[], inside: (p: P3) => number): P3[] =>
  piece.flatMap((p, i) => {
    const q = piece[(i + 1) % piece.length]!;
    const [a, b] = [inside(p), inside(q)];
    const k = a / (a - b);
    const crossed: P3[] = a * b < 0 ? [[p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k]] : [];
    return a >= 0 ? [p, ...crossed] : crossed;
  });

/** The lower end of the walls in straight pieces from south to north: x, height, x, height. */
const SILL = [[-400, PLATFORM], ...ARCHES.flatMap(([from, to, top]) => Array.from({ length: 13 }, (_, i) => [from + ((to - from) * i) / 12, PLATFORM + (top - PLATFORM) * (1 - Math.abs(i / 6 - 1) ** 2.2)]))].flatMap(
  ([x, y], i, all) => (i ? [[...all[i - 1]!, x!, y!] as [number, number, number, number]] : []),
);

/** Diamonds of punched metal in a few shades, cut off along the arches; under the ceiling they show from inside too. */
function skin(solid: Solid): void {
  const rand = mulberry32(5);
  const [around, rows] = [2 * Math.round(BEND / 2.3), 14];
  const at = (i: number, j: number): P3 => hull(Math.min(Math.max((2 * i) / around - 1, -1), 1) * BEND, Math.min(Math.max(j / rows, 0), 1));
  for (let j = 0; j <= rows; j++) {
    for (let i = j % 2; i <= around; i += 2) {
      const piece = [at(i, j - 1), at(i - 1, j), at(i, j + 1), at(i + 1, j)] as const;
      const [low, right, high, left] = piece;
      const color = new Color(SKIN[Math.floor(rand() * 4)]).multiplyScalar(1 - 0.3 * (j / rows) ** 2);
      const [u, v] = [right.map((n, k) => n - left[k]!), high.map((n, k) => n - low[k]!)] as [number[], number[]];
      const normal: P3 = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
      const over = ([x0, y0, x1, y1]: (typeof SILL)[number]) => ([x, y]: P3): number => y - y0 - ((x - x0) / (x1 - x0)) * (y1 - y0);
      const near = SILL.filter(([x0, , x1]) => x1 > Math.min(...piece.map((p) => p[0])) && x0 < Math.max(...piece.map((p) => p[0])));
      const whole = near.every((span) => piece.every((p) => over(span)(p) > -1e-6));
      for (const p of whole ? [piece] : near.map((span) => cut(cut(cut(piece, ([x]) => x - span[0]), ([x]) => span[2] - x), over(span)))) {
        for (let k = 1; k + 1 < p.length; k += 2) {
          const [a, b, c, d] = [p[0]!, p[k]!, p[k + 1]!, p[k + 2] ?? p[k + 1]!];
          solid.quad(a, b, c, d, color, unit(normal));
          if (low[1] < CEILING) solid.quad(d, c, b, a, LINING, unit([-normal[0], -normal[1], -normal[2]]));
        }
      }
    }
  }
}

const unit = (v: P3): P3 => {
  const length = Math.hypot(...v);
  return [v[0] / length, v[1] / length, v[2] / length];
};

/** The round silver edge in pieces, along the deck and the bridge. */
function rim(solid: Solid): void {
  const pieces = Math.round((2 * POD_AT) / 2.4);
  const step = (2 * POD_AT) / pieces;
  for (let i = 0; i < pieces; i++) {
    const ends = [(i + 1) * step - POD_AT, i * step - POD_AT];
    const rows = [-100, -55, -10, 35, 80].map((degrees) => {
      const a = (degrees * Math.PI) / 180;
      return ends.map((along): P3 => {
        const [x, z] = edge(along, -ROUND * Math.cos(a));
        return [x, DECK - ROUND + ROUND * Math.sin(a), z];
      });
    });
    solid.add(sheet(...rows), SILVER[i % 2]!);
  }
}

/** The round deck that looks at the fountain: a flat bowl on one column. */
function pod(solid: Solid): void {
  const ring = (r: number, y: number, sides = 32): P3[] =>
    Array.from({ length: sides + 1 }, (_, i) => [POD.x + Math.cos((i / sides) * Math.PI * 2) * r, y, -Math.sin((i / sides) * Math.PI * 2) * r]);
  const { radius: r } = POD;
  solid.add(sheet(...[-90, -45, 0, 45, 90].map((degrees) => ring(r + ROUND * 1.1 * Math.cos((degrees * Math.PI) / 180), DECK - 0.55 + 0.55 * Math.sin((degrees * Math.PI) / 180)))), SILVER[0]);
  solid.add(sheet(ring(2.2, DECK - 3), ring(r, DECK - 1.1)), DARK).add(sheet(ring(0.01, DECK - 3), ring(2.2, DECK - 3)), DARK);
  solid.add(sheet(ring(r, DECK), ring(0.01, DECK)), BOARDS).add(sheet(ring(0.21, -0.2, 12), ring(0.21, DECK - 3, 12)), WHITE);
}

/** The bus station in the middle of the road; `ground`: the height of the median. */
export function busStation(ground: number): Furnishing {
  const solid = new Solid();
  const glass = new Solid();
  const lamps: P3[] = [];
  const foot = ground - ROAD.y;
  skin(solid);
  rim(solid);
  pod(solid);

  // The upper floor and the ceiling under it, the wall that closes the south, and the bridge with its belly.
  const inside = (Math.asin((CEILING - PLATFORM) / RISE) * 2) / Math.PI;
  for (let i = 0; i < 40; i++) {
    const [a, b] = [(-BEND * (i + 1)) / 40, (-BEND * i) / 40];
    const [[x, z], [x1, z1]] = [edge(a), edge(b)];
    solid.quad([x, DECK, -z], [x1, DECK, -z1], [x1, DECK, z1], [x, DECK, z], FLOOR);
    const [[xc, , zc], [xd, , zd]] = [hull(a, inside), hull(b, inside)];
    solid.quad([xc, CEILING, zc], [xd, CEILING, zd], [xd, CEILING, -zd], [xc, CEILING, -zc], WHITE);
  }
  const end = Array.from({ length: 9 }, (_, i) => [hull(-BEND, i / 8), hull(BEND, i / 8)]);
  solid.add(sheet(...end), DARK).add(sheet(...end.map((row) => row.toReversed())), LINING);
  const [bridge0, bridge1] = [edge(POD_AT)[0], edge(BEND)[0]];
  bar(solid, bridge0, bridge1, [[DECK, -BRIDGE], [DECK, BRIDGE]], BOARDS);
  bar(solid, bridge0, bridge1 + 3, [[DECK - 0.9, BRIDGE], [DECK - 2, 1], [DECK - 2, -1], [DECK - 0.9, -BRIDGE]], DARK);
  solid.tube([-296, -0.2, 0], [-296, DECK - 2, 0], 0.18, 0.18, 12, WHITE);

  // The platform, with a ramp down to the crossing on either side of it.
  const [south, north] = [CROSSING.x - CROSSING.half, CROSSING.x + CROSSING.half];
  for (const [x0, y0, x1, y1, half] of [[-286.2, PLATFORM, south - 8, PLATFORM, FOOT], [south - 8, PLATFORM, south, foot, RAMP], [north, foot, north + 8, PLATFORM, RAMP], [north + 8, PLATFORM, -152, PLATFORM, FOOT]] as const) {
    solid.block([[x0, y0, half], [x1, y1, half], [x1, y1, -half], [x0, y0, -half]], -0.2, PLINTH);
  }

  for (const [x0, x1] of SHOPS) {
    const roof = oval(x0, x1, 5.75);
    fence(solid, roof, DECK + 2.8, DECK + 3.4, () => BAND);
    fence(solid, oval(x0 + 0.8, x1 - 0.8, 5.6), DECK, DECK + 2.8, (i) => (i % 2 ? BRICK : MILKY));
    roof.slice(1, roof.length / 2).forEach(([x, z], i) => {
      const [xa, za] = roof[i]!;
      solid.quad([xa, DECK + 3.4, za], [x, DECK + 3.4, z], [x, DECK + 3.4, -z], [xa, DECK + 3.4, -za], BAND);
    });
  }

  const place = (part: Solid): Solid => new Solid().put(part, [0, ROAD.y, MIDDLE_Z]);
  return { solid: place(solid), glass: place(glass), lamps: lamps.map(([x, y, z]) => [x, y + ROAD.y, z + MIDDLE_Z]) };
}
