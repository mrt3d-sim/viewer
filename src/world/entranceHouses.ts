import { CatmullRomCurve3, CircleGeometry, SplineCurve, TorusGeometry, TubeGeometry, Vector2, Vector3, type Matrix4 } from 'three';
import { facilityRect, inRect, PASSAGES, WELLS, type Rect } from '../scene/layout';
import { hedge, TACTILE, type Furnishing } from './furniture';
import { bmx } from './rides';
import { placing, SHINE, Solid, type P3 } from './solid';
import { PAVEMENT_Y } from './thamrin';

/** Over the ground of the streets: the floor of an entrance, and the upper end of the walls round a stairwell in the station file. */
const FLOOR = 0.8;
const WELL_TOP = 0.2;
/** So deep the stone goes: not quite down to the ceilings of the passages, which begin at -4.7. */
const CELLAR = -4.6;
/** Over the railing that the station file puts round every stairwell. */
const OVER_RAILING = 1.95;

const STONE = '#3F4042';
const STEP = '#77767A';
const PAVING = '#8E8D89';
const FRAME = '#C9CCCC';
const RAIL = '#A9AEB2';
const SHEET = '#B4B8BA';
const SOFFIT = '#D6D8D6';
const WHITE = '#DADBD7';
const PANEL = '#A7A9A8';
const CLADDING = ['#74766F', '#70726B'] as const;
const LIGHT = '#FFF0DA';
const PANE = '#A9C3C6';
const BLUE = '#27365F';

type Line = readonly (readonly [along: number, high: number])[];
/** The roof of Entrance E, measured in photos of it: metres from its front edge, height over the pavement. */
const ROOF: Line = [[0, 5.4], [2.6, 5], [5.6, 5], [9.1, 4.65], [12.2, 3.5], [14.2, 1.7]];
/** That of C has no free edge: it begins at the bus station. */
const ROOF_C: Line = [[0, 6], [3.5, 5.75], [6.5, 5.4], [9.6, 4.7], [12.2, 3.5], [14, 1.7]];
const ROOF_THICK = 0.18;
/** The stone reaches this high under the pillars at the way in. */
const PILLAR_FOOT = PAVEMENT_Y + 1.2;

const middle = ([from, to]: readonly [number, number]): number => (from + to) / 2;

/** A floor with its holes, and the edges of these down to the walls of the stairwells. */
function floor(s: Solid, { x: [x0, x1], z: [z0, z1] }: Rect, holes: readonly Rect[]): void {
  const rows = [z0, ...holes.flatMap(({ z }) => z).filter((z) => z > z0 && z < z1), z1].sort((a, b) => a - b);
  rows.slice(1).forEach((far, i) => {
    const near = rows[i]!;
    let from = x0;
    for (const { x } of [...holes.filter(({ z }) => z[0] < far && z[1] > near).sort((a, b) => a.x[0] - b.x[0]), { x: [x1, x1] }]) {
      if (x[0] > from) s.quad([from, FLOOR, far], [x[0], FLOOR, far], [x[0], FLOOR, near], [from, FLOOR, near], PAVING);
      from = x[1];
    }
  });
  for (const { x: [a, b], z: [c, d] } of holes) {
    s.quad([a, WELL_TOP, d], [a, WELL_TOP, c], [a, FLOOR, c], [a, FLOOR, d], WHITE).quad([b, WELL_TOP, c], [b, WELL_TOP, d], [b, FLOOR, d], [b, FLOOR, c], WHITE);
    s.quad([a, WELL_TOP, c], [b, WELL_TOP, c], [b, FLOOR, c], [a, FLOOR, c], WHITE);
    // A hole that reaches the edge of the floor is open there: the ramp of B comes in.
    if (d < z1) s.quad([b, WELL_TOP, d], [a, WELL_TOP, d], [a, FLOOR, d], [b, FLOOR, d], WHITE);
  }
}

/** An upright post or bar without the ends, which nobody sees. */
function post(s: Solid, [x0, y0, z0]: P3, [x1, y1, z1]: P3, color: string): Solid {
  return s
    .quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color)
    .quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color)
    .quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color)
    .quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color);
}

/** Two steps up to a floor whose edge lies at 0; they come out to +x, between z0 and z1. The strip for blind people before them is one of the `PLATES`. */
function steps(z0: number, z1: number): Solid {
  return new Solid()
    .box([0, WELL_TOP, z0], [0.7, PAVEMENT_Y + 0.15, z1], STEP)
    .box([0, PAVEMENT_Y + 0.15, z0], [0.35, PAVEMENT_Y + 0.3, z1], STEP)
    .box([-0.9, FLOOR, z0 + 0.1], [-0.3, FLOOR + 0.012, z1 - 0.1], TACTILE)
    .quad([0, PAVEMENT_Y + 0.3, z1], [0, PAVEMENT_Y + 0.3, z0], [0, FLOOR, z0], [0, FLOOR, z1], STEP);
}

/** A hand rail from one place to another, each on the ground there. */
function rail(s: Solid, from: P3, to: P3, posts: number): void {
  const up = ([x, y, z]: P3, by: number): P3 => [x, y + by, z];
  for (const by of [0.55, 0.95]) s.tube(up(from, by), up(to, by), 0.03, 0.03, 4, RAIL);
  for (let i = 0; i < posts; i++) {
    const k = i / (posts - 1);
    const at: P3 = [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k, from[2] + (to[2] - from[2]) * k];
    post(s, [at[0] - 0.02, at[1], at[2] - 0.02], [at[0] + 0.02, at[1] + 0.95, at[2] + 0.02], RAIL);
  }
}

/** Over the low end of a stair and its railing, which our station leaves open in front of the houses: stone up to `base`, a clipped hedge on it. At x1 stands the house: leaves would come out of its wall inside. */
function trough(s: Solid, { x: [x0, x1], z: [z0, z1] }: Rect, base: number): Matrix4[] {
  s.box([x0, WELL_TOP, z0], [x1, base, z1], STONE);
  return hedge(s, x0 + 0.05, x1 - 0.6, () => z0 + 0.05, () => z1 - 0.05, base, OVER_RAILING - base);
}

interface House {
  /** The stair or escalator under it, and its plinth, both from the top step (0) with the way in to +x. */
  well: Rect;
  plinth: Rect;
  line: Line;
  /** The stairs of our station are longer than the real ones: so many metres more of level roof. */
  longer: number;
  /** How far the roof reaches out before the top step, and how far behind its edge the pillars at the way in stand. */
  eave: number;
  pillars: number;
  /** Of the glass next to the way in, how many metres are closed panels. */
  panels: number;
  sheet: string;
  /** How far the roof reaches over the walls: that of C may not hang over the bus lane. */
  brim: number;
}

/** The roof from its front edge to its low end, and how far to both sides it reaches. */
const roofLine = ({ line, eave, longer }: House): Vector2[] => line.map(([along, high], i) => new Vector2(eave - along - (i > 1 ? longer : 0), PAVEMENT_Y + high));
const WALL_OUT = 0.04;
const roofHalf = ({ plinth, brim }: House): number => plinth.z[1] + WALL_OUT + brim;

/** An upright sheet from x0 to x1 (x0 < x1), each with its low and its high end; it shows to +z or to -z. The next one goes on from it. */
function sheet(s: Solid, [x0, low0, high0]: P3, [x1, low1, high1]: P3, z: number, to: number, color: string): void {
  if (to > 0) s.piece([x0, low0, z], [x1, low1, z], [x1, high1, z], [x0, high0, z], color);
  else s.piece([x1, low1, z], [x0, low0, z], [x0, high0, z], [x1, high1, z], color);
}

/**
 * The glass house of an entrance. Its roof is highest over the way in and bends down to the plinth at the closed end; a planted trough
 * closes over the rest of the stair.
 */
function glassHouse(house: House): Furnishing {
  const { well, plinth, eave, pillars, panels, sheet: roof } = house;
  const solid = new Solid();
  const glass = new Solid();
  const line = new SplineCurve(roofLine(house)).getPoints(15);
  const [front, back] = [line[0]!, line.at(-1)!];
  const under = (x: number): number => {
    const i = Math.max(1, line.findIndex((p) => p.x <= x));
    const [a, b] = [line[i - 1]!, line[i]!];
    return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x) - ROOF_THICK;
  };
  const half = plinth.z[1];
  const landing = plinth.x[1];
  const pillar = eave - pillars;
  const wall = half + WALL_OUT;
  const edge = roofHalf(house);
  const base = PAVEMENT_Y + 0.8;
  // The solid band under the edge of the roof grows from the pillars to the plinth.
  const band = (x: number): number => Math.max(under(x) - 0.28 - 1.5 * ((pillar - x) / (pillar - back.x)) ** 2, base);

  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    solid.piece([b.x, b.y, edge], [a.x, a.y, edge], [a.x, a.y, -edge], [b.x, b.y, -edge], roof);
    solid.piece([b.x, b.y - ROOF_THICK, -edge], [a.x, a.y - ROOF_THICK, -edge], [a.x, a.y - ROOF_THICK, edge], [b.x, b.y - ROOF_THICK, edge], SOFFIT);
    const x1 = Math.min(a.x, pillar - 0.36);
    for (const side of [1, -1]) {
      sheet(solid, [b.x, b.y - ROOF_THICK, b.y], [a.x, a.y - ROOF_THICK, a.y], side * edge, side, roof);
      if (b.x >= x1) continue;
      for (const [z, to] of [[side * wall, side], [side * (wall - 0.08), -side]] as const) {
        sheet(solid, [b.x, band(b.x), under(b.x)], [x1, band(x1), under(x1)], z, to, roof);
        // A gap under the band lets the air in.
        if (band(x1) - 0.1 > base) sheet(glass, [b.x, base, Math.max(base, band(b.x) - 0.1)], [x1, base, band(x1) - 0.1], z - to * 0.03, to, PANE);
      }
    }
  }
  solid.quad([front.x, front.y - ROOF_THICK, edge], [front.x, front.y - ROOF_THICK, -edge], [front.x, front.y, -edge], [front.x, front.y, edge], roof);
  solid.quad([back.x, back.y - ROOF_THICK, -edge], [back.x, back.y - ROOF_THICK, edge], [back.x, back.y, edge], [back.x, back.y, -edge], roof);

  for (const side of [1, -1]) {
    const between = (a: number, b: number): [number, number] => (side > 0 ? [a, b] : [-b, -a]);
    const [p0, p1] = between(half - 0.3, wall);
    post(solid, [pillar - 0.36, PILLAR_FOOT, p0], [pillar, under(pillar), p1], FRAME);
    const [s0, s1] = between(half - 0.12, wall);
    solid.box([back.x, WELL_TOP, s0], [Math.max(pillar, landing), base, s1], STONE);
    // Under the ground it keeps the low sun off the walls of the stairwell: the decks of the road throw no shadow.
    solid.box([plinth.x[0], CELLAR, s0], [landing, WELL_TOP, s1], STONE);
    if (panels) {
      const [q0, q1] = between(half - 0.1, wall);
      const [r0, r1] = between(half - 0.1, wall - 0.01);
      solid.box([pillar - panels, base, q0], [pillar, PILLAR_FOOT, q1], STONE).box([pillar - panels, PILLAR_FOOT, r0], [pillar - 0.36, under(pillar - panels), r1], PANEL);
    }
    // Slim posts in pairs.
    const [t0, t1] = between(half - 0.03, half + 0.03);
    let x = pillar - (panels ? panels + 0.4 : 2.2);
    for (; x > back.x && band(x) - base > 0.5; x -= 2.2) for (const dx of [0, 0.34]) post(solid, [x + dx - 0.03, base, t0], [x + dx + 0.03, band(x + dx), t1], FRAME);
    // A flat bar runs through them to the last pair.
    solid.box([x + 2.2, base + 0.95, t0], [pillar - (panels || 0.36), base + 1, t1], FRAME);
  }
  floor(solid, { x: [back.x, landing], z: plinth.z }, [{ x: [back.x, 0], z: well.z }]);
  const leaves = trough(solid, { x: [plinth.x[0], back.x + 0.02], z: [-wall, wall] }, base);
  solid.quad([back.x + 0.03, WELL_TOP, half - 0.12], [back.x + 0.03, WELL_TOP, -half + 0.12], [back.x + 0.03, OVER_RAILING, -half + 0.12], [back.x + 0.03, OVER_RAILING, half - 0.12], SOFFIT);
  solid.quad([back.x + 0.02, base, -half + 0.12], [back.x + 0.02, base, half - 0.12], [back.x + 0.02, OVER_RAILING, half - 0.12], [back.x + 0.02, OVER_RAILING, -half + 0.12], roof);
  solid.quad([well.x[0], WELL_TOP - 0.01, well.z[0]], [back.x + 0.02, WELL_TOP - 0.01, well.z[0]], [back.x + 0.02, WELL_TOP - 0.01, well.z[1]], [well.x[0], WELL_TOP - 0.01, well.z[1]], WHITE);
  for (let x = eave - 1.4; under(x) > PAVEMENT_Y + 4.3; x -= 2.6) for (const z of half < 2 ? [0] : [-1.1, 1.1]) solid.box([x - 0.14, under(x - 0.07) - 0.05, z - 0.6], [x, under(x - 0.07) + 0.05, z + 0.6], LIGHT, SHINE.night);
  return { solid, glass, lamps: [[landing / 2, FLOOR, 0]], leaves };
}

/** So far the steps before a house reach out. */
const STEPS_M = 1;

/** Before a house on the pavement: steps between sloping cheeks of stone with hand rails. */
function wayUp({ plinth, eave, pillars }: House): Solid {
  const solid = new Solid();
  const half = plinth.z[1];
  const [pillar, foot] = [eave - pillars, plinth.x[1] + STEPS_M];
  const [low, high] = [PAVEMENT_Y + 0.25, PILLAR_FOOT];
  for (const side of [1, -1]) {
    const [c0, c1] = side > 0 ? [half - 0.3, half + 0.05] : [-half - 0.05, -half + 0.3];
    solid.block([[pillar - 0.4, high, c1], [foot, low, c1], [foot, low, c0], [pillar - 0.4, high, c0]], WELL_TOP, STONE);
    rail(solid, [pillar + 0.1, high - 0.2, side * (half - 0.15)], [foot - 0.1, low - 0.2, side * (half - 0.15)], 3);
  }
  return solid.put(steps(-half + 0.3, half - 0.3), [plinth.x[1], 0, 0]);
}

const add = (to: Required<Furnishing> & { lamps: P3[]; leaves: Matrix4[] }, part: Pick<Furnishing, 'solid'> & Partial<Furnishing>, x = 0, z = 0, degrees = 0): void => {
  const there = placing(x, 0, z, degrees);
  to.solid.put(part.solid, [x, 0, z], degrees);
  if (part.glass) to.glass.put(part.glass, [x, 0, z], degrees);
  for (const lamp of part.lamps ?? []) to.lamps.push(new Vector3(...lamp).applyMatrix4(there).toArray());
  for (const strip of part.leaves ?? []) to.leaves.push(there.clone().multiply(strip));
};

const [WELL_A, ESCALATOR_B, STAIR_B, WELL_C, WELL_D, WELL_E, WELL_F] = WELLS as readonly [Rect, Rect, Rect, Rect, Rect, Rect, Rect];
const LIFT_B = facilityRect('LFT-3');
/** The house of B, as wide as the real one: over both stairwells, the lift between them and the turn behind the top steps (the plinth of ENT-B in shell.yaml). */
export const BLOCK_B = { x: [23.1, 39.3], z: [-51.2, -23.8], top: PAVEMENT_Y + 6 } as const;
/** Its openings to the road, along x, each beside a stairwell: to the escalator, to the lift, to the stair. */
export const DOORS_B = [[23.9, 26.6], [29, 32.5], [35.7, 38.6]] as const;

/**
 * Entrance B: one low block of metal panels with three openings to the road. You go in heading west, pass the stairwell and turn back to its
 * top step (the real flights turn half way down, ours are straight); the ramp in the middle leads to the lift.
 */
function buildingB(): Furnishing & { lamps: P3[] } {
  const solid = new Solid();
  const { x: [x0, x1], z: [back, front], top: high } = BLOCK_B;
  const [toEscalator, toLift, toStair] = DOORS_B;
  const [m0, m1] = [toEscalator[1] + 0.2, toLift[1] + 0.7];
  const [ceiling, low] = [PAVEMENT_Y + 3.75, PAVEMENT_Y + 5];

  // Walls: a foot of dark stone, metal panels over it.
  const wall = (a0: number, a1: number, c0: number, c1: number): void => {
    solid.box([a0 - 0.03, 0, c0 - 0.03], [a1 + 0.03, PAVEMENT_Y + 1.15, c1 + 0.03], STONE).box([a0, PAVEMENT_Y + 1.15, c0], [a1, ceiling, c1], CLADDING[0]);
  };
  /** The front in panels, as wide as one real panel or a little less, in two tones. */
  const panels = (a: number, b: number, y0: number, y1: number, z: number, row: number): void => {
    const n = Math.ceil((b - a) / 2.4);
    const at = (i: number): number => a + ((b - a) * i) / n;
    for (let i = 0; i < n; i++) solid.quad([at(i), y0, z], [at(i + 1), y0, z], [at(i + 1), y1, z], [at(i), y1, z], CLADDING[(i + row) % 2]!);
  };
  const ends = [x0, ...DOORS_B.flat(), x1];
  for (let i = 0; i < ends.length; i += 2) {
    const [a, b] = [ends[i]!, ends[i + 1]!];
    wall(a, b, front - 0.5, front);
    panels(a, b, PAVEMENT_Y + 1.15, PAVEMENT_Y + 2.45, front + 0.02, 0);
    panels(a, b, PAVEMENT_Y + 2.45, ceiling, front + 0.02, 1);
  }
  wall(x0, x0 + 0.3, back, front - 0.5);
  wall(x1 - 0.3, x1, back, front - 0.5);
  wall(x0, x1, back - 0.3, back);
  // Over them the block, higher in the middle.
  solid.box([x0, ceiling, back - 0.3], [x1, low, front], CLADDING[1]).box([m0, ceiling, back + 9], [m1, high, front + 0.25], CLADDING[0]);
  panels(x0, m0, ceiling, low, front + 0.02, 0);
  panels(m0, m1, ceiling, high, front + 0.27, 0);
  panels(m1, x1, ceiling, low, front + 0.02, 1);
  solid.quad([x0, ceiling - 0.02, back], [x1, ceiling - 0.02, back], [x1, ceiling - 0.02, front], [x0, ceiling - 0.02, front], SOFFIT);
  for (const x of [toEscalator, ESCALATOR_B.x, toLift, STAIR_B.x, toStair].map(middle)) {
    for (let z = front - 1; z > back + 1; z -= 3.2) {
      if (!inRect(LIFT_B, x, z, -0.3)) solid.add(new CircleGeometry(0.17, 10).rotateX(Math.PI / 2).translate(x, ceiling - 0.03, z), LIGHT, SHINE.night);
    }
  }

  // Its floor, and in the middle the ramp up to the lift.
  const ramp: Rect = { x: [...toLift], z: [front - 5.6, front] };
  floor(solid, { x: [x0, x1], z: [back, front] }, [ESCALATOR_B, STAIR_B, LIFT_B, ramp]);
  solid.block([[ramp.x[0], PAVEMENT_Y + 0.01, front], [ramp.x[1], PAVEMENT_Y + 0.01, front], [ramp.x[1], FLOOR, ramp.z[0]], [ramp.x[0], FLOOR, ramp.z[0]]], WELL_TOP, PAVING);
  for (const x of [ramp.x[0] + 0.12, ramp.x[1] - 0.12]) rail(solid, [x, FLOOR, ramp.z[0]], [x, PAVEMENT_Y, front], 4);
  const lamps: P3[] = [[middle(LIFT_B.x), FLOOR, LIFT_B.z[1] + 1.5]];
  for (const [[a, b], { x, z }] of [[toEscalator, ESCALATOR_B], [toStair, STAIR_B]] as const) {
    solid.put(steps(-b, -a), [0, 0, front], 90);
    lamps.push([middle([a, b]), FLOOR, front - 3], [middle(x), FLOOR, z[0] - 2]);
  }
  return { solid, glass: new Solid(), lamps };
}

const SHAFT = facilityRect('LFT-2');
/** The lid of its tower, and the glass canopy over its door: how far each reaches out and where it ends. */
const LID = { x: [SHAFT.x[0] - 0.52, SHAFT.x[1] + 0.52], z: [middle(SHAFT.z) - 2.07, middle(SHAFT.z) + 2.07], top: PAVEMENT_Y + 6.8 } as const;
const PORCH = { x: [SHAFT.x[1] + 0.4, SHAFT.x[1] + 2.8], z: [middle(SHAFT.z) - 1.95, middle(SHAFT.z) + 1.95], top: PAVEMENT_Y + 4.55 } as const;

/** How far the ramp comes out from the tower. */
const RAMP_LIFT_M = 5.2;

/** The tower of the lift between D and E: a foot of dark stone, glass, louvres and a flat lid; the door looks north, where a ramp comes up. */
function liftTower(): Furnishing {
  const solid = new Solid();
  const glass = new Solid();
  const at = middle(SHAFT.z);
  const [x0, x1] = [SHAFT.x[0] - 0.4, SHAFT.x[1] + 0.4];
  const [z0, z1] = [at - 1.95, at + 1.95];
  const [stone, top] = [PAVEMENT_Y + 3, PAVEMENT_Y + 6];
  const door = [at - 0.65, at + 0.65] as const;
  solid
    .box([x0, WELL_TOP, z0], [x0 + 0.3, stone, z1], STONE)
    .box([x0 + 0.3, WELL_TOP, z0], [x1, stone, z0 + 0.3], STONE)
    .box([x0 + 0.3, WELL_TOP, z1 - 0.3], [x1, stone, z1], STONE)
    .box([x1 - 0.3, WELL_TOP, z0 + 0.3], [x1, stone, door[0]], STONE)
    .box([x1 - 0.3, WELL_TOP, door[1]], [x1, stone, z1 - 0.3], STONE)
    .box([x1 - 0.3, FLOOR + 2.1, door[0]], [x1, stone, door[1]], STONE);
  for (const z of door) solid.box([x1 - 0.2, FLOOR, Math.min(z, at) + 0.01], [x1 - 0.14, FLOOR + 2.1, Math.max(z, at) - 0.01], '#8C9196');
  for (const x of [x0 + 0.06, x1 - 0.06]) for (const z of [z0 + 0.06, at, z1 - 0.06]) solid.box([x - 0.06, stone, z - 0.06], [x + 0.06, top, z + 0.06], FRAME);
  for (const y of [stone, stone + 1.1, stone + 1.9]) for (const z of [z0, z1 - 0.06]) solid.box([x0, y, z], [x1, y + 0.06, z + 0.06], FRAME);
  for (const y of [stone, stone + 1.1, stone + 1.9]) for (const x of [x0, x1 - 0.06]) solid.box([x, y, z0], [x + 0.06, y + 0.06, z1], FRAME);
  glass.box([x0 + 0.05, stone, z0 + 0.05], [x1 - 0.05, top, z1 - 0.05], PANE);
  for (let i = 0; i < 4; i++) solid.box([x0 - 0.03, top + i * 0.16, z0 - 0.03], [x1 + 0.03, top + i * 0.16 + 0.1, z1 + 0.03], i % 2 ? SHEET : WHITE);
  solid.box([LID.x[0], top + 0.64, LID.z[0]], [LID.x[1], LID.top, LID.z[1]], WHITE);
  // The canopy over the door, the landing and the ramp: panes in a white frame on three arms, which are deep at the wall, and a strip lamp under it.
  const { x: [, out], top: high } = PORCH;
  const [root, edge] = [high - 0.42, high - 0.14];
  solid.box([out - 0.1, edge, z0], [out, high, z1], WHITE);
  for (const z of [z0, at - 0.05, z1 - 0.1]) {
    const far = z + 0.1;
    solid
      .quad([x1, root, far], [out - 0.1, edge, far], [out - 0.1, high, far], [x1, high, far], WHITE)
      .quad([out - 0.1, edge, z], [x1, root, z], [x1, high, z], [out - 0.1, high, z], WHITE)
      .quad([x1, root, z], [out - 0.1, edge, z], [out - 0.1, edge, far], [x1, root, far], WHITE)
      .quad([x1, high, far], [out - 0.1, high, far], [out - 0.1, high, z], [x1, high, z], WHITE);
  }
  glass.box([x1, high - 0.08, z0 + 0.1], [out - 0.1, high - 0.05, z1 - 0.1], PANE);
  solid.box([x1 + 1, edge - 0.23, at - 0.7], [x1 + 1.08, edge - 0.16, at + 0.7], LIGHT, SHINE.night);
  const [land, foot] = [x1 + 1.3, x1 + RAMP_LIFT_M];
  const [r0, r1] = [at - 0.85, at + 0.85];
  solid.box([x1, WELL_TOP, r0], [land, FLOOR, r1], STONE).block([[land, FLOOR, r1], [foot, PAVEMENT_Y + 0.01, r1], [foot, PAVEMENT_Y + 0.01, r0], [land, FLOOR, r0]], WELL_TOP, STONE);
  for (const z of [r0 + 0.06, r1 - 0.06]) {
    rail(solid, [x1, FLOOR, z], [land, FLOOR, z], 2);
    rail(solid, [land, FLOOR, z], [foot, PAVEMENT_Y, z], 3);
  }
  return { solid, glass, lamps: [[x1 + 0.9, FLOOR, at]] };
}

const [HUB, ARCH, PITCH] = [0.35, 0.78, 0.9];
const RACK_M = 2 * ARCH + 4 * PITCH;
/** Where the rack beside the lift between D and E begins. */
const RACK_LIFT = { x: SHAFT.x[0] - 0.9, z: middle(SHAFT.z) + 0.9 } as const;
/** And the one in the middle of the pavement between the crossing and the people before the steps of Entrance A (owner, 26 December 2026): the start view looks past it. */
const RACK_A = { x: -181.05, z: -23.6 } as const;
/** The pavement that this rack, the tower and its ramp take. */
export const AT_LIFT: Rect = { x: [RACK_LIFT.x - RACK_M, SHAFT.x[1] + 0.4 + RAMP_LIFT_M], z: [middle(SHAFT.z) - 1.95, middle(SHAFT.z) + 1.95] };

/** A rack for bicycles: one tube bent into a wave from the hub of one wheel to that of another; it begins at 0 and goes to -x. `near`: right before the start view, without a corner to be seen. */
function rack(near: boolean): Solid {
  const solid = new Solid();
  const points: [number, number][] = [[HUB, HUB]];
  for (let i = 0; i < 5; i++) {
    const x = ARCH + i * PITCH;
    if (i > 0) points.push([x - 0.24, 0.4]);
    points.push([x - 0.2, 0.88], [x, 1.06], [x + 0.2, 0.88]);
    if (i < 4) points.push([x + 0.24, 0.4], [x + PITCH / 2, 0.12]);
  }
  const end = RACK_M - HUB;
  points.push([end, HUB]);
  const wave = new CatmullRomCurve3(points.map(([x, y]) => new Vector3(-x, y, 0)));
  const [pieces, sides, round] = near ? [100, 6, 28] : [46, 3, 11];
  // From joint to joint it turns by the same angle: there are many in the bends, and a straight leg is one piece.
  const ways = Array.from({ length: 801 }, (_, i) => wave.getTangent(i / 800));
  const turned = [0];
  for (let i = 1; i < ways.length; i++) turned.push(turned[i - 1]! + ways[i]!.angleTo(ways[i - 1]!));
  wave.getUtoTmapping = (u) => turned.findIndex((angle) => angle >= u * turned.at(-1)!) / 800;
  solid.add(new TubeGeometry(wave, pieces, 0.04, sides), BLUE, SHINE.steel);
  for (const x of [HUB, end]) solid.add(new TorusGeometry(0.3, 0.05, sides, round).translate(-x, HUB, 0), WHITE, SHINE.steel);
  return solid;
}

/** The plinth of a stair: as wide as its passage, from there to its way in, and a little farther than the railing at its low end. */
const plinthOf = (well: Rect, passage: Rect, north: boolean): Rect => ({ x: north ? [passage.x[0], well.x[1] + 0.36] : [well.x[0] - 0.36, passage.x[1]], z: passage.z });
/** C stands in the median. Its house begins at the tip of the round nose of the bus station, whose glass link comes to here below the nose (`TO_C` in `busStation.ts`). */
const SOUTH_C = WELL_C.x[0] - 0.36;

/** The glass houses, and where the top step of each is: x, z and how far it is turned. Who comes from the south goes in heading north (A, C, D), who comes from the north heading south (E, F). */
const HOUSES = ([
  [WELL_A, plinthOf(WELL_A, PASSAGES.A[1]!, true), true, { eave: 1.8 }],
  [WELL_D, plinthOf(WELL_D, PASSAGES.D[0]!, true), true, { eave: 1.8 }],
  [WELL_E, plinthOf(WELL_E, PASSAGES.E[0]!, false), false, { eave: 4.9, longer: 6.6 }],
  [WELL_F, plinthOf(WELL_F, PASSAGES.F[1]!, false), false, { eave: 3.1, longer: 4.8 }],
  [WELL_C, { x: [SOUTH_C, WELL_C.x[1] + 0.36], z: [WELL_C.z[0] - 0.3, WELL_C.z[1] + 0.3] }, true, { line: ROOF_C, eave: WELL_C.x[0] - SOUTH_C, longer: 1, pillars: 0, panels: 2.3, sheet: WHITE, brim: 0 }],
] as [Rect, Rect, boolean, Partial<House>][]).map(([well, plinth, north, form]) => {
  const [top, side] = [north ? well.x[0] : well.x[1], middle(plinth.z)];
  const turned = ({ x, z }: Rect): Rect => (north ? { x: [top - x[1], top - x[0]], z: [side - z[1], side - z[0]] } : { x: [x[0] - top, x[1] - top], z: [z[0] - side, z[1] - side] });
  const house: House = { well: turned(well), plinth: turned(plinth), line: ROOF, eave: 0, pillars: 2.6, panels: 0, sheet: SHEET, longer: 3.6, brim: 0.16, ...form };
  return { house, at: [top, side, north ? 180 : 0] as const };
});

/** The strips for blind people across the way in: before the lower step of A, D, E and F, before the steps and the ramp of B. They lie in the pavement (`flatGeometry`). */
export const PLATES: readonly Rect[] = [
  ...HOUSES.filter(({ house }) => !house.panels).map(({ house: { plinth }, at: [x, z, turn] }): Rect => {
    const [a, b] = [1, 1.6].map((out) => x + (turn ? -1 : 1) * (plinth.x[1] + out)) as [number, number];
    return { x: [Math.min(a, b), Math.max(a, b)], z: [z - plinth.z[1] + 0.3, z + plinth.z[1] - 0.3] };
  }),
  ...DOORS_B.map(([a, b]): Rect => ({ x: [a, b], z: [BLOCK_B.z[1] + 1, BLOCK_B.z[1] + 1.6] })),
];

/** Panels, a foot of stone and the back wall reach so far out of the block of B at most. */
const REACH = 0.35;

/** Points round every house with its steps, and round the tower of the lift and the canopy before it; only ramps and bicycle racks reach out of them. */
export const HOUSE_HULLS: readonly (readonly P3[])[] = [
  ...HOUSES.map(({ house, at: [x, z, turn] }) => {
    const [low, high] = house.plinth.x;
    const there = placing(x, 0, z, turn);
    return [...roofLine(house), new Vector2(low, OVER_RAILING), new Vector2(low, 0), new Vector2(high + STEPS_M, PILLAR_FOOT), new Vector2(high + STEPS_M, 0)].flatMap(({ x: along, y }) =>
      [-1, 1].map((side) => new Vector3(along, y, side * roofHalf(house)).applyMatrix4(there).toArray()),
    );
  }),
  ...[BLOCK_B, LID, PORCH].map(({ x, z, top }) => [x[0] - REACH, x[1] + REACH].flatMap((a) => [z[0] - REACH, z[1] + REACH].flatMap((b): P3[] => [[a, 0, b], [a, top, b]]))),
];

/** What stands over the stairs and lifts that the station model leaves open to the sky, and the bicycle racks beside them. */
export function entranceHouses(): Required<Furnishing> {
  const all = { solid: new Solid(), glass: new Solid(), lamps: [] as P3[], leaves: [] as Matrix4[] };
  for (const { house, at } of HOUSES) {
    add(all, glassHouse(house), ...at);
    if (!house.panels) add(all, { solid: wayUp(house) }, ...at);
  }
  add(all, buildingB());
  add(all, liftTower());
  add(all, { solid: new Solid().put(rack(false), [0, PAVEMENT_Y, 0]) }, RACK_LIFT.x, RACK_LIFT.z);
  add(all, { solid: new Solid().put(rack(true), [0, PAVEMENT_Y, 0]) }, RACK_A.x, RACK_A.z);
  // It stands across the rack in the second dip from the north, its front wheel to the road, and leans against the tube there.
  all.solid.put(bmx(), [RACK_A.x - ARCH - 1.5 * PITCH + 0.07, PAVEMENT_Y, RACK_A.z - 0.1], 90);
  return all;
}
