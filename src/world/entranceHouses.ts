import { SplineCurve, Vector2, Vector3 } from 'three';
import { PASSAGES, WELLS, type Rect } from '../scene/layout';
import type { Furnishing } from './furniture';
import { placing, SHINE, Solid, type P3 } from './solid';

/** Heights over the ground of the streets, as in `streetObjects.ts`. */
const PAVEMENT = 0.35;
const FLOOR = 0.8;
/** Over the railing that the station file puts round every stairwell. */
const OVER_RAILING = 1.95;

const STONE = '#3F4042';
const STEP = '#77767A';
const FRAME = '#C9CCCC';
const RAIL = '#A9AEB2';
const SHEET = '#B4B8BA';
const SOFFIT = '#D6D8D6';
const WHITE = '#DADBD7';
const PANEL = '#A7A9A8';
const HEDGE = '#4E6B32';
const TACTILE = '#E3BC55';
const LIGHT = '#FFF0DA';
const PANE = '#A9C3C6';

/** The roof of entrance E, measured in photos of it: metres from its front edge, height over the pavement. */
const ROOF = [[0, 5.4], [2.6, 5], [5.6, 5], [9.1, 4.65], [12.2, 3.5], [14.2, 1.7]] as const;
const ROOF_THICK = 0.18;
/** From the front edge to the pillars at the way in. */
const PILLARS = ROOF[1][0];

interface House {
  /** Metres of open stair, of floor before its top step, and from the middle to the edge of the plinth. */
  well: number;
  landing: number;
  half: number;
  /** How far the roof reaches out before the top step, how much longer it is than that of E, and how much higher. */
  eave: number;
  longer: number;
  higher: number;
  sheet: string;
  /** Over the low end of the stair: the plinth, or the hedge of the median. */
  lid: string;
  /** Of the glass next to the way in, how many metres are closed panels. */
  panels: number;
  steps: boolean;
}

/** An upright sheet from x0 to x1 (x0 < x1), each with its low and its high end; it shows to +z or to -z. */
function sheet(s: Solid, [x0, low0, high0]: P3, [x1, low1, high1]: P3, z: number, to: number, color: string): void {
  if (to > 0) s.quad([x0, low0, z], [x1, low1, z], [x1, high1, z], [x0, high0, z], color);
  else s.quad([x1, low1, z], [x0, low0, z], [x0, high0, z], [x1, high1, z], color);
}

/**
 * The glass house of an entrance: 0 is the top step, the way in looks to +x, the stair goes down to -x. The roof is highest over the
 * way in and bends down to the plinth at the closed end. The stairs of our station are longer than the real ones: the plinth closes over the rest.
 */
function glassHouse({ well, landing, half, eave, longer, higher, sheet: roof, lid, panels, steps }: House): Furnishing {
  const solid = new Solid();
  const glass = new Solid();
  const line = new SplineCurve(ROOF.map(([along, h], i) => new Vector2(eave - along - (i > 1 ? longer : 0), PAVEMENT + h + higher * Math.min(1, (14.2 - along) / 8)))).getPoints(15);
  const [front, back] = [line[0]!, line.at(-1)!];
  const at = (x: number): number => {
    const i = Math.max(1, line.findIndex((p) => p.x <= x));
    const [a, b] = [line[i - 1]!, line[i]!];
    return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
  };
  const pillar = eave - PILLARS;
  const wall = half + 0.04;
  const edge = half + 0.2;

  // The solid band under the edge of the roof grows from the pillars to the plinth.
  const band = (x: number): number => Math.max(at(x) - ROOF_THICK - 0.28 - 1.5 * ((pillar - x) / (pillar - back.x)) ** 2, base(x));
  const base = (x: number): number => (x > pillar ? PAVEMENT + 1.2 : PAVEMENT + 0.75);

  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    solid.quad([b.x, b.y, edge], [a.x, a.y, edge], [a.x, a.y, -edge], [b.x, b.y, -edge], roof);
    solid.quad([b.x, b.y - ROOF_THICK, -edge], [a.x, a.y - ROOF_THICK, -edge], [a.x, a.y - ROOF_THICK, edge], [b.x, b.y - ROOF_THICK, edge], SOFFIT);
    for (const side of [1, -1]) sheet(solid, [b.x, b.y - ROOF_THICK, b.y], [a.x, a.y - ROOF_THICK, a.y], side * edge, side, roof);
    const x1 = Math.min(a.x, pillar);
    if (b.x >= x1) continue;
    for (const side of [1, -1]) {
      for (const [z, to] of [[side * wall, side], [side * (wall - 0.08), -side]] as const) {
        sheet(solid, [b.x, band(b.x), at(b.x) - ROOF_THICK], [x1, band(x1), at(x1) - ROOF_THICK], z, to, roof);
        const closed = x1 > pillar - panels;
        const gap = closed ? 0 : 0.1;
        if (band(x1) - gap > base(x1)) sheet(closed ? solid : glass, [b.x, base(b.x), Math.max(base(b.x), band(b.x) - gap)], [x1, base(x1 - 0.01), band(x1) - gap], z - to * 0.03, to, closed ? PANEL : PANE);
      }
    }
  }
  solid.quad([front.x, front.y - ROOF_THICK, edge], [front.x, front.y - ROOF_THICK, -edge], [front.x, front.y, -edge], [front.x, front.y, edge], roof);
  solid.quad([back.x, back.y - ROOF_THICK, -edge], [back.x, back.y - ROOF_THICK, edge], [back.x, back.y, edge], [back.x, back.y, -edge], roof);

  for (const side of [1, -1]) {
    const across = (from: number, to: number): [number, number] => (side > 0 ? [from, to] : [-to, -from]);
    const [p0, p1] = across(half - 0.3, half + 0.06);
    solid.box([pillar - 0.36, FLOOR, p0], [pillar, at(pillar) - ROOF_THICK, p1], FRAME);
    const [s0, s1] = across(half - 0.12, wall);
    solid.box([back.x, PAVEMENT - 0.05, s0], [pillar, PAVEMENT + 0.75, s1], STONE);
    const [t0, t1] = across(half - 0.03, half + 0.03);
    // Slim posts in pairs.
    for (let x = pillar - 2.2; band(x) - base(x) > 0.5; x -= 2.2) for (const dx of [0, 0.34]) solid.box([x + dx - 0.03, PAVEMENT + 0.75, t0], [x + dx + 0.03, band(x + dx), t1], FRAME);
  }
  solid.box([-well - 0.36, PAVEMENT - 0.05, -wall], [back.x + 0.02, OVER_RAILING, wall], lid);
  solid.quad([-well, PAVEMENT - 0.07, -half + 0.2], [back.x + 0.02, PAVEMENT - 0.07, -half + 0.2], [back.x + 0.02, PAVEMENT - 0.07, half - 0.2], [-well, PAVEMENT - 0.07, half - 0.2], WHITE);

  if (steps) {
    const foot = landing + 0.7;
    for (const side of [1, -1]) {
      const [c0, c1] = side > 0 ? [half - 0.3, wall] : [-wall, -half + 0.3];
      const low = PAVEMENT + 0.25;
      const high = PAVEMENT + 1.2;
      solid.block([[pillar - 0.4, high, c1], [foot + 0.3, low, c1], [foot + 0.3, low, c0], [pillar - 0.4, high, c0]], PAVEMENT - 0.05, STONE);
      const z = side * (half - 0.15);
      solid.tube([pillar + 0.1, high + 0.75, z], [foot + 0.3, low + 0.75, z], 0.03, 0.03, 5, RAIL);
      for (const x of [pillar + 0.4, foot + 0.1]) solid.tube([x, PAVEMENT + 0.2, z], [x, low + 0.75 + ((high - low) * (foot + 0.3 - x)) / (foot + 0.7 - pillar), z], 0.025, 0.025, 5, RAIL);
    }
    solid.box([landing, PAVEMENT - 0.05, -half + 0.3], [foot, PAVEMENT + 0.15, half - 0.3], STEP);
    solid.box([landing, PAVEMENT + 0.15, -half + 0.3], [landing + 0.35, PAVEMENT + 0.3, half - 0.3], STEP);
    solid.box([foot + 0.3, PAVEMENT, -half + 0.3], [foot + 0.9, PAVEMENT + 0.012, half - 0.3], TACTILE);
    solid.box([landing - 0.9, FLOOR, -half + 0.4], [landing - 0.3, FLOOR + 0.012, half - 0.4], TACTILE);
  }
  for (let x = eave - 1.4; at(x) > PAVEMENT + higher + 4.2; x -= 2.6) for (const z of [-half / 2, half / 2]) solid.box([x - 1.3, at(x - 0.65) - ROOF_THICK - 0.05, z - 0.07], [x, at(x - 0.65) - ROOF_THICK + 0.05, z + 0.07], LIGHT, SHINE.night);
  return { solid, glass, lamps: [[landing / 2, FLOOR, 0]] };
}

const middle = ([from, to]: readonly [number, number]): number => (from + to) / 2;

/** What stands over the stairs and lifts that the station model leaves open to the sky. */
export function entranceHouses(): Furnishing {
  const solid = new Solid();
  const glass = new Solid();
  const lamps: P3[] = [];
  const stand = (part: Furnishing, x: number, z: number, degrees = 0): void => {
    const there = placing(x, 0, z, degrees);
    solid.put(part.solid, [x, 0, z], degrees);
    glass.put(part.glass, [x, 0, z], degrees);
    for (const lamp of part.lamps) lamps.push(new Vector3(...lamp).applyMatrix4(there).toArray());
  };

  // Who comes from the south goes in heading north (C, D), who comes from the north heading south (E, F).
  const house = (well: Rect, plinth: Rect, north: boolean, form: Pick<House, 'eave' | 'longer' | 'higher' | 'sheet' | 'lid' | 'panels' | 'steps'>): void => {
    const top = north ? well.x[0] : well.x[1];
    const landing = north ? top - plinth.x[0] : plinth.x[1] - top;
    stand(glassHouse({ well: well.x[1] - well.x[0], landing, half: (plinth.z[1] - plinth.z[0]) / 2, ...form }), top, middle(plinth.z), north ? 180 : 0);
  };
  const plain = { longer: 3.6, higher: 0, sheet: SHEET, lid: STONE, panels: 0, steps: true };
  const [, , , wellC, wellD, wellE, wellF] = WELLS as readonly [Rect, Rect, Rect, Rect, Rect, Rect, Rect];
  house(wellD, PASSAGES.D[0]!, true, { ...plain, eave: 1.8 });
  house(wellE, PASSAGES.E[0]!, false, { ...plain, eave: 4.9 });
  house(wellF, PASSAGES.F[1]!, false, { ...plain, eave: 3.1 });
  // The plinth of C goes 3.9 m south of its top step and 0.3 m round it (the station file); the bus station ends at x -152.
  const plinthC: Rect = { x: [wellC.x[0] - 3.9, wellC.x[1]], z: [wellC.z[0] - 0.3, wellC.z[1] + 0.3] };
  house(wellC, plinthC, true, { ...plain, eave: wellC.x[0] + 152, higher: 0.55, sheet: WHITE, lid: HEDGE, panels: 2.3, steps: false });
  return { solid, glass, lamps };
}
