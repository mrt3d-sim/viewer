import { CatmullRomCurve3, CircleGeometry, SplineCurve, TorusGeometry, TubeGeometry, Vector2, Vector3 } from 'three';
import { facilityRect, PASSAGES, WELLS, type Rect } from '../scene/layout';
import type { Furnishing } from './furniture';
import { placing, SHINE, Solid, type P3 } from './solid';
import { CROSSING, PAVEMENT_Y } from './thamrin';

/** Over the ground of the streets: the floor of an entrance, and the upper end of the walls round a stairwell in the station file. */
const FLOOR = 0.8;
const WELL_TOP = 0.2;
/** Over the railing that the station file puts round every stairwell. */
const OVER_RAILING = 1.95;

const STONE = '#3F4042';
const STEP = '#77767A';
/** The floor of the bus station at Entrance C. */
const PLATFORM = 1.3;
const PAVING = '#8E8D89';
const FRAME = '#C9CCCC';
const RAIL = '#A9AEB2';
const SHEET = '#B4B8BA';
const SOFFIT = '#D6D8D6';
const WHITE = '#DADBD7';
const PANEL = '#A7A9A8';
const CLADDING = ['#74766F', '#70726B'] as const;
const HEDGE = '#4E6B32';
const TACTILE = '#E3BC55';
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
    s.quad([a, WELL_TOP, c], [b, WELL_TOP, c], [b, FLOOR, c], [a, FLOOR, c], WHITE).quad([b, WELL_TOP, d], [a, WELL_TOP, d], [a, FLOOR, d], [b, FLOOR, d], WHITE);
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

/** Two steps up to a floor whose edge lies at 0; they come out to +x, between z0 and z1, with the strips for blind people. */
function steps(z0: number, z1: number): Solid {
  return new Solid()
    .box([0, WELL_TOP, z0], [0.7, PAVEMENT_Y + 0.15, z1], STEP)
    .box([0, PAVEMENT_Y + 0.15, z0], [0.35, PAVEMENT_Y + 0.3, z1], STEP)
    .box([1, PAVEMENT_Y, z0], [1.6, PAVEMENT_Y + 0.012, z1], TACTILE)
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

/** Over the low end of a stair and its railing, which our station leaves open in front of the houses: stone up to `base`, a clipped hedge on it. */
function trough(s: Solid, { x: [x0, x1], z: [z0, z1] }: Rect, base: number): void {
  s.box([x0, WELL_TOP, z0], [x1, base, z1], STONE).box([x0 + 0.05, base, z0 + 0.05], [x1 - 0.05, OVER_RAILING, z1 - 0.05], HEDGE);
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
  /** Of the glass next to the way in, how many metres are closed panels: there the floor goes up to that of the bus station. */
  panels: number;
  sheet: string;
  /** How far the roof reaches over the walls: that of C may not hang over the bus lane. */
  brim: number;
}

/** An upright sheet from x0 to x1 (x0 < x1), each with its low and its high end; it shows to +z or to -z. */
function sheet(s: Solid, [x0, low0, high0]: P3, [x1, low1, high1]: P3, z: number, to: number, color: string): void {
  if (to > 0) s.quad([x0, low0, z], [x1, low1, z], [x1, high1, z], [x0, high0, z], color);
  else s.quad([x1, low1, z], [x0, low0, z], [x0, high0, z], [x1, high1, z], color);
}

/**
 * The glass house of an entrance. Its roof is highest over the way in and bends down to the plinth at the closed end; a planted trough
 * closes over the rest of the stair.
 */
function glassHouse({ well, plinth, line: measured, longer, eave, pillars, panels, sheet: roof, brim }: House): Furnishing {
  const solid = new Solid();
  const glass = new Solid();
  const line = new SplineCurve(measured.map(([along, high], i) => new Vector2(eave - along - (i > 1 ? longer : 0), PAVEMENT_Y + high))).getPoints(15);
  const [front, back] = [line[0]!, line.at(-1)!];
  const under = (x: number): number => {
    const i = Math.max(1, line.findIndex((p) => p.x <= x));
    const [a, b] = [line[i - 1]!, line[i]!];
    return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x) - ROOF_THICK;
  };
  const half = plinth.z[1];
  const landing = plinth.x[1];
  const pillar = eave - pillars;
  const wall = half + 0.04;
  const edge = wall + brim;
  const base = PAVEMENT_Y + 0.8;
  // The solid band under the edge of the roof grows from the pillars to the plinth.
  const band = (x: number): number => Math.max(under(x) - 0.28 - 1.5 * ((pillar - x) / (pillar - back.x)) ** 2, base);

  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    solid.quad([b.x, b.y, edge], [a.x, a.y, edge], [a.x, a.y, -edge], [b.x, b.y, -edge], roof);
    solid.quad([b.x, b.y - ROOF_THICK, -edge], [a.x, a.y - ROOF_THICK, -edge], [a.x, a.y - ROOF_THICK, edge], [b.x, b.y - ROOF_THICK, edge], SOFFIT);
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
    if (panels) {
      const [q0, q1] = between(half - 0.1, wall);
      const [r0, r1] = between(half - 0.1, wall - 0.01);
      solid.box([pillar - panels, base, q0], [pillar, PILLAR_FOOT, q1], STONE).box([pillar - panels, PILLAR_FOOT, r0], [pillar - 0.36, under(pillar - panels), r1], PANEL);
    }
    // Slim posts in pairs.
    const [t0, t1] = between(half - 0.03, half + 0.03);
    for (let x = pillar - (panels ? panels + 0.4 : 2.2); band(x) - base > 0.5; x -= 2.2) for (const dx of [0, 0.34]) post(solid, [x + dx - 0.03, base, t0], [x + dx + 0.03, band(x + dx), t1], FRAME);
  }
  const level = panels ? 2 : landing;
  floor(solid, { x: [back.x, level], z: plinth.z }, [{ x: [back.x, 0], z: well.z }]);
  if (panels) solid.block([[level, FLOOR, half], [landing, PLATFORM, half], [landing, PLATFORM, -half], [level, FLOOR, -half]], WELL_TOP, PAVING);
  trough(solid, { x: [plinth.x[0], back.x + 0.02], z: [-wall, wall] }, base);
  solid.quad([back.x + 0.03, WELL_TOP, half - 0.12], [back.x + 0.03, WELL_TOP, -half + 0.12], [back.x + 0.03, OVER_RAILING, -half + 0.12], [back.x + 0.03, OVER_RAILING, half - 0.12], STONE);
  solid.quad([well.x[0], WELL_TOP - 0.01, well.z[0]], [back.x + 0.02, WELL_TOP - 0.01, well.z[0]], [back.x + 0.02, WELL_TOP - 0.01, well.z[1]], [well.x[0], WELL_TOP - 0.01, well.z[1]], WHITE);
  for (let x = eave - 1.4; under(x) > PAVEMENT_Y + 4.3; x -= 2.6) for (const z of [-half / 2, half / 2]) solid.box([x - 1.3, under(x - 0.65) - 0.05, z - 0.07], [x, under(x - 0.65) + 0.05, z + 0.07], LIGHT, SHINE.night);
  return { solid, glass, lamps: [[level / 2, FLOOR, 0]] };
}

/** Between the bus station, whose platform ends at x -152, and the house of C: glass in white frames, on the platform and as wide as it. */
function link(): Furnishing {
  const solid = new Solid();
  const glass = new Solid();
  const [x0, x1, z0, z1, top] = [-155.2, -152, -2.56, 1.76, PLATFORM + 3.6];
  for (const z of [z0, z1]) {
    for (const x of [x0, (x0 + x1) / 2, x1 - 0.1]) post(solid, [x, PLATFORM, z - 0.05], [x + 0.1, top, z + 0.05], FRAME);
    for (const y of [1.05, 2.2]) solid.box([x0, PLATFORM + y, z - 0.03], [x1, PLATFORM + y + 0.06, z + 0.03], FRAME);
    glass.box([x0, PLATFORM + 0.1, z - 0.01], [x1, top, z + 0.01], PANE);
  }
  // The house of C is narrower: a pane closes the rest in the north.
  glass.box([x1 - 0.06, PLATFORM + 0.1, z0], [x1 - 0.04, top, -1], PANE);
  solid.box([x0 - 0.2, top, z0 - 0.15], [x1, top + 0.14, z1 + 0.15], WHITE);
  solid.box([x0 + 0.8, top - 0.05, -0.5], [x1 - 0.6, top + 0.02, -0.3], LIGHT, SHINE.night);
  return { solid, glass, lamps: [[middle([x0, x1]), PLATFORM, -0.4]] };
}

/** Before a house on the pavement: steps between sloping cheeks of stone with hand rails. */
function wayUp({ plinth, eave, pillars }: House): Solid {
  const solid = new Solid();
  const half = plinth.z[1];
  const [pillar, foot] = [eave - pillars, plinth.x[1] + 1];
  const [low, high] = [PAVEMENT_Y + 0.25, PILLAR_FOOT];
  for (const side of [1, -1]) {
    const [c0, c1] = side > 0 ? [half - 0.3, half + 0.05] : [-half - 0.05, -half + 0.3];
    solid.block([[pillar - 0.4, high, c1], [foot, low, c1], [foot, low, c0], [pillar - 0.4, high, c0]], WELL_TOP, STONE);
    rail(solid, [pillar + 0.1, high - 0.2, side * (half - 0.15)], [foot - 0.1, low - 0.2, side * (half - 0.15)], 3);
  }
  return solid.put(steps(-half + 0.3, half - 0.3), [plinth.x[1], 0, 0]);
}

const add = (to: Furnishing & { lamps: P3[] }, part: Pick<Furnishing, 'solid'> & Partial<Furnishing>, x = 0, z = 0, degrees = 0): void => {
  const there = placing(x, 0, z, degrees);
  to.solid.put(part.solid, [x, 0, z], degrees);
  if (part.glass) to.glass.put(part.glass, [x, 0, z], degrees);
  for (const lamp of part.lamps ?? []) to.lamps.push(new Vector3(...lamp).applyMatrix4(there).toArray());
};

/**
 * Entrance B: one low block of metal panels round both our stairs and the lift, with three openings to the road (the real one is 16 m wide,
 * our stairs stand farther apart). You go in heading west, pass the stairwell and turn back to its top step; the ramp in the middle leads to the lift.
 */
function buildingB(): Furnishing & { lamps: P3[] } {
  const solid = new Solid();
  const glass = new Solid();
  const [stair, escalator, lift] = [WELLS[1]!, WELLS[2]!, facilityRect('LFT-3')];
  const [x0, x1] = [stair.x[0] - 3, escalator.x[1] + 3];
  // Over the lift, and to the turn behind the top steps.
  const [front, back] = [lift.z[1] + 0.6, Math.min(stair.z[0], escalator.z[0]) - 4];
  const doors = [[stair.x[1] + 1.2, stair.x[1] + 7.2], [lift.x[0] - 3.2, lift.x[1] + 3.4], [escalator.x[0] - 7.2, escalator.x[0] - 1.2]] as const;
  const [m0, m1] = [doors[1][0] - 1.2, doors[1][1] + 1.2];
  const [low, high] = [PAVEMENT_Y + 5, PAVEMENT_Y + 6];
  const [ceiling, lobby] = [PAVEMENT_Y + 3.75, back + 9];

  // Walls: a foot of dark stone, metal panels over it.
  const wall = (a0: number, a1: number, c0: number, c1: number, top: number): void => {
    solid.box([a0 - 0.03, WELL_TOP, c0 - 0.03], [a1 + 0.03, PAVEMENT_Y + 1.15, c1 + 0.03], STONE).box([a0, PAVEMENT_Y + 1.15, c0], [a1, top, c1], CLADDING[0]);
  };
  /** The front in panels, as wide as one real panel or a little less, in two tones. */
  const panels = (a: number, b: number, y0: number, y1: number, z: number, row: number): void => {
    const n = Math.ceil((b - a) / 2.4);
    const at = (i: number): number => a + ((b - a) * i) / n;
    for (let i = 0; i < n; i++) solid.quad([at(i), y0, z], [at(i + 1), y0, z], [at(i + 1), y1, z], [at(i), y1, z], CLADDING[(i + row) % 2]!);
  };
  const ends = [x0, ...doors.flat(), x1];
  for (let i = 0; i < ends.length; i += 2) {
    const [a, b] = [ends[i]!, ends[i + 1]!];
    wall(a, b, front - 0.5, front, ceiling);
    panels(a, b, PAVEMENT_Y + 1.15, PAVEMENT_Y + 2.45, front + 0.02, 0);
    panels(a, b, PAVEMENT_Y + 2.45, ceiling, front + 0.02, 1);
  }
  wall(x0, x0 + 0.3, back, front - 0.5, ceiling);
  wall(x1 - 0.3, x1, back, front - 0.5, ceiling);
  wall(x0, x1, back - 0.3, back, ceiling);
  for (const x of [m0, m1]) wall(x - 0.1, x + 0.1, back, front - 0.5, ceiling);
  wall(m0, m1, lobby - 0.2, lobby, ceiling);
  // Over them the block, higher in the middle.
  solid.box([x0, ceiling, back - 0.3], [x1, low, front], CLADDING[1]).box([m0, ceiling, lobby], [m1, high, front + 0.25], CLADDING[0]);
  panels(x0, m0, ceiling, low, front + 0.02, 0);
  panels(m0, m1, ceiling, high, front + 0.27, 0);
  panels(m1, x1, ceiling, low, front + 0.02, 1);
  solid.quad([x0, ceiling - 0.02, back], [x1, ceiling - 0.02, back], [x1, ceiling - 0.02, front], [x0, ceiling - 0.02, front], SOFFIT);
  const light = (x: number, z: number): Solid => solid.add(new CircleGeometry(0.17, 10).rotateX(Math.PI / 2).translate(x, ceiling - 0.03, z), LIGHT, SHINE.night);
  for (const [a, b] of doors) for (let x = a + 0.8; x < b; x += 1.55) for (const z of [front - 1, front - 3.4]) light(x, z);
  for (const { x, z } of [stair, escalator]) for (let k = z[0] - 2; k < front - 5; k += 3.2) for (const a of [middle(x), middle(x) + (x === stair.x ? 3.6 : -3.6)]) light(a, k);

  // Its floor: whole behind the side doors; in the middle a ramp goes up beside the lift, and round it to its door.
  const ramp = { x: [lift.x[1] + 0.6, doors[1][1]] as [number, number], z: [front - 5.6, front] as [number, number] };
  floor(solid, { x: [x0, x1], z: [back, front] }, [stair, escalator, lift, ramp].map(({ x, z }) => ({ x, z: [z[0], Math.min(z[1], front)] })));
  solid.block([[ramp.x[0], PAVEMENT_Y + 0.01, front], [ramp.x[1], PAVEMENT_Y + 0.01, front], [ramp.x[1], FLOOR, ramp.z[0]], [ramp.x[0], FLOOR, ramp.z[0]]], WELL_TOP, PAVING);
  for (const x of [ramp.x[0] + 0.12, ramp.x[1] - 0.12]) rail(solid, [x, FLOOR, ramp.z[0]], [x, PAVEMENT_Y, front], 4);
  solid.box([doors[1][0], WELL_TOP, front - 0.02], [ramp.x[0], FLOOR - 0.01, front], STONE);
  rail(solid, [doors[1][0], FLOOR, front - 0.1], [ramp.x[0], FLOOR, front - 0.1], 5);
  const lamps: P3[] = [];
  for (const [a, b] of [doors[0], doors[2]]) {
    solid.put(steps(-b, -a), [0, 0, front], 90);
    lamps.push([middle([a, b]), FLOOR, front - 3]);
  }
  lamps.push([middle(doors[1]), FLOOR, front - 3]);

  // Between it and the road the low ends of both stairs lie under planted troughs.
  for (const { x: [a, b], z: [, end] } of [stair, escalator]) {
    trough(solid, { x: [a - 0.4, b + 0.4], z: [front + 0.02, end + 0.4] }, 1.05);
    solid.quad([a, WELL_TOP - 0.01, front], [b, WELL_TOP - 0.01, front], [b, WELL_TOP - 0.01, end], [a, WELL_TOP - 0.01, end], WHITE);
  }
  return { solid, glass, lamps };
}

/** The tower of the lift between D and E: a foot of dark stone, glass, louvres and a flat lid; the door looks north, where a ramp comes up. */
function liftTower(): Furnishing {
  const solid = new Solid();
  const glass = new Solid();
  const shaft = facilityRect('LFT-2');
  const at = middle(shaft.z);
  const [x0, x1] = [shaft.x[0] - 0.4, shaft.x[1] + 0.4];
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
  solid.box([x0 - 0.12, top + 0.64, z0 - 0.12], [x1 + 0.12, top + 0.8, z1 + 0.12], WHITE);
  // The glass canopy over the door, the landing and the ramp.
  glass.box([x1, FLOOR + 2.75, z0 + 0.3], [x1 + 2.2, FLOOR + 2.8, z1 - 0.3], PANE);
  for (const z of [z0 + 0.3, at, z1 - 0.36]) solid.box([x1, FLOOR + 2.65, z], [x1 + 2.2, FLOOR + 2.75, z + 0.06], FRAME);
  const [land, foot] = [x1 + 1.7, x1 + 6];
  const [r0, r1] = [at - 0.85, at + 0.85];
  solid.box([x1, WELL_TOP, r0], [land, FLOOR, r1], STONE).block([[land, FLOOR, r1], [foot, PAVEMENT_Y + 0.01, r1], [foot, PAVEMENT_Y + 0.01, r0], [land, FLOOR, r0]], WELL_TOP, STONE);
  for (const z of [r0 + 0.06, r1 - 0.06]) {
    rail(solid, [x1, FLOOR, z], [land, FLOOR, z], 2);
    rail(solid, [land, FLOOR, z], [foot, PAVEMENT_Y, z], 3);
  }
  return { solid, glass, lamps: [[x1 + 0.9, FLOOR, at]] };
}

/** A rack for bicycles: one tube bent into a wave from the hub of one wheel to that of another; it begins at 0 and goes to -x. */
function rack(): Solid {
  const solid = new Solid();
  const [hub, arch, pitch] = [0.35, 0.78, 0.9];
  const wave: [number, number][] = [[hub, hub]];
  for (let i = 0; i < 5; i++) {
    const x = arch + i * pitch;
    if (i > 0) wave.push([x - 0.24, 0.4]);
    wave.push([x - 0.2, 0.88], [x, 1.06], [x + 0.2, 0.88]);
    if (i < 4) wave.push([x + 0.24, 0.4], [x + pitch / 2, 0.12]);
  }
  const end = 2 * arch + 4 * pitch - hub;
  wave.push([end, hub]);
  solid.add(new TubeGeometry(new CatmullRomCurve3(wave.map(([x, y]) => new Vector3(-x, y, 0))), 44, 0.04, 3), BLUE);
  for (const x of [hub, end]) solid.add(new TorusGeometry(0.3, 0.05, 3, 11).translate(-x, hub, 0), WHITE);
  return solid;
}

/** What stands over the stairs and lifts that the station model leaves open to the sky, and the bicycle racks beside them. */
export function entranceHouses(): Furnishing {
  const all = { solid: new Solid(), glass: new Solid(), lamps: [] as P3[] };
  // Who comes from the south goes in heading north (C, D), who comes from the north heading south (E, F).
  const house = (well: Rect, plinth: Rect, north: boolean, form: Partial<House>): void => {
    const [top, side] = [north ? well.x[0] : well.x[1], middle(plinth.z)];
    const turned = ({ x, z }: Rect): Rect => (north ? { x: [top - x[1], top - x[0]], z: [side - z[1], side - z[0]] } : { x: [x[0] - top, x[1] - top], z: [z[0] - side, z[1] - side] });
    const spec: House = { well: turned(well), plinth: turned(plinth), line: ROOF, eave: 0, pillars: 2.6, panels: 0, sheet: SHEET, longer: 3.6, brim: 0.16, ...form };
    add(all, glassHouse(spec), top, side, north ? 180 : 0);
    if (!spec.panels) add(all, { solid: wayUp(spec) }, top, side, north ? 180 : 0);
  };
  const [, , , wellC, wellD, wellE, wellF] = WELLS as readonly [Rect, Rect, Rect, Rect, Rect, Rect, Rect];
  /** The plinth of a stair: as wide as its passage, from there to its way in, and a little farther than the railing at its low end. */
  const plinth = (well: Rect, passage: Rect, north: boolean): Rect => ({ x: north ? [passage.x[0], well.x[1] + 0.36] : [well.x[0] - 0.36, passage.x[1]], z: passage.z });
  house(wellD, plinth(wellD, PASSAGES.D[0]!, true), true, { eave: 1.8 });
  house(wellE, plinth(wellE, PASSAGES.E[0]!, false), false, { eave: 4.9, longer: 6.6 });
  house(wellF, plinth(wellF, PASSAGES.F[1]!, false), false, { eave: 3.1, longer: 4.8 });
  // C stands in the median, where the bus station ends.
  const south = -152;
  house(wellC, { x: [south, wellC.x[1] + 0.36], z: [wellC.z[0] - 0.3, wellC.z[1] + 0.3] }, true, { line: ROOF_C, eave: wellC.x[0] - south, pillars: 0, panels: 2.3, sheet: WHITE, brim: 0 });
  add(all, link());
  add(all, buildingB());
  add(all, liftTower());
  const lift = facilityRect('LFT-2');
  add(all, { solid: new Solid().put(rack(), [0, PAVEMENT_Y, 0]) }, lift.x[0] - 0.9, middle(lift.z) + 0.9);
  add(all, { solid: new Solid().put(rack(), [0, PAVEMENT_Y, 0]) }, CROSSING.x - 5.5, -20.6);
  return all;
}
