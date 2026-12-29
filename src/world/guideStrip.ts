import { ENTRANCES, grow, inRect, type Rect } from '../scene/layout';
import { AT_LIFT, BLOCK_B, DOORS_B, HOUSE_HULLS } from './entranceHouses';
import { SHELTER_ROOF, type Box } from './furniture';
import type { P3 } from './solid';
import { CROSSING, kerbAt, PAVEMENT_Y, RAMP_M, ROAD, STOPS, WALKS } from './thamrin';

/** How far behind the kerb the strip lies, and half its width. */
const BEHIND_KERB_M = 3.4;
const HALF_M = 0.15;
/** It is one tile wide. */
export const TILE_M = 2 * HALF_M;
/** It turns off so far before what stands in its way, and passes so far beside it where the pavement is wide enough. */
const TURN_M = 1.5;
const BESIDE_M = 0.9;

const span = (values: number[]): [number, number] => [Math.min(...values), Math.max(...values)];
export const around = (points: readonly P3[]): Box => ({ x: span(points.map(([x]) => x)), z: span(points.map(([, , z]) => z)), top: Math.max(...points.map(([, y]) => y)) });

/** What stands on the pavements: the houses of the entrances, the lift between D and E with its ramp and its bicycle rack, the shelters of the stops. */
export const STANDING: readonly Box[] = [
  ...HOUSE_HULLS.map(around),
  { ...AT_LIFT, top: PAVEMENT_Y + 1.1 },
  ...STOPS.map(({ x, z }): Box => ({ x: [x + SHELTER_ROOF.x[0], x + SHELTER_ROOF.x[1]], z: [z + SHELTER_ROOF.z[0], z + SHELTER_ROOF.z[1]], top: PAVEMENT_Y + SHELTER_ROOF.y[1] })),
];

/** The strip that guides blind people along both pavements, in straight pieces: round what stands in its way, and to the steps of the entrances. */
export function guideStrip(): Rect[] {
  const out: Rect[] = [];
  const lay = (x: [number, number], z: [number, number]): number => out.push(grow({ x: span(x), z: span(z) }, HALF_M));
  for (const side of [-1, 1] as const) {
    const line = kerbAt(side, 0) + side * BEHIND_KERB_M;
    const inTheWay: Rect[] = [];
    for (const { x, z } of STANDING.filter((r) => r.z[0] < line + 0.5 && r.z[1] > line - 0.5).sort((a, b) => a.x[0] - b.x[0])) {
      const last = inTheWay.at(-1);
      // No room to come back to the line in between: both are passed as one.
      if (last && x[0] - last.x[1] < 4 * TURN_M) inTheWay.splice(-1, 1, { x: span([...last.x, ...x]), z: span([...last.z, ...z]) });
      else inTheWay.push({ x, z });
    }

    let from = ROAD.x[0] + RAMP_M;
    for (const thing of inTheWay) {
      const [a, b] = thing.x;
      const [far, edge] = side < 0 ? [thing.z[0], WALKS[0]] : [thing.z[1], WALKS[1]];
      const [turn, back] = [a - TURN_M, b + TURN_M];
      const behind = far + side * Math.min((side * (edge - far)) / 2, BESIDE_M);
      lay([from, turn], [line, line]);
      for (const x of [turn, back]) lay([x, x], [line, behind]);
      lay([turn, back], [behind, behind]);
      for (const { position: [x, , z] } of Object.values(ENTRANCES)) if (inRect(thing, x, z)) lay(x - a < b - x ? [turn, a - HALF_M] : [b + HALF_M, back], [line, line]);
      from = back;
    }
    lay([from, ROAD.x[1] - RAMP_M], [line, line]);

    // Where people wait to cross, and the way there.
    const wait = kerbAt(side, CROSSING.x) + side * 0.5;
    lay([CROSSING.x, CROSSING.x], [line, wait + side * HALF_M]);
    out.push({ x: [CROSSING.x - 2, CROSSING.x + 2], z: span([wait, wait + side * 0.6]) });
  }
  for (const [a, b] of DOORS_B) {
    const x = (a + b) / 2;
    lay([x, x], [BLOCK_B.z[1] + 1.6, kerbAt(-1, 0) - BEHIND_KERB_M]);
  }
  return out;
}
