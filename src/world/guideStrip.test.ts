import { Box3, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { grow, overlaps, WELLS, type Rect } from '../scene/layout';
import { BLOCK_B, DOORS_B, entranceHouses, HOUSE_HULLS } from './entranceHouses';
import { guideStrip } from './guideStrip';
import street from './street.json';
import { CROSSING, kerbAt, PAVEMENT_Y, RAMP_M, ROAD, STOPS, WALKS } from './thamrin';

const pieces = guideStrip();
const at = ({ x, z }: Rect): string => `${x.map((v) => v.toFixed(1)).join(' … ')} / ${z.map((v) => v.toFixed(1)).join(' … ')}`;
const pairs = (flat: readonly number[], size: number): [number, number][] => Array.from({ length: flat.length / size }, (_, i) => [flat[i * size]! / 10, flat[i * size + 1]! / 10]);

describe('the strip that guides blind people', () => {
  it('lies on the pavement, clear of what stands there', () => {
    const things: [string, Rect][] = [
      ...HOUSE_HULLS.map((points, i): [string, Rect] => {
        const [xs, zs] = [points.map(([x]) => x), points.map(([, , z]) => z)];
        return [`house ${i}`, { x: [Math.min(...xs), Math.max(...xs)], z: [Math.min(...zs), Math.max(...zs)] }];
      }),
      ...WELLS.map((well, i): [string, Rect] => [`stairwell ${i}`, well]),
      // The posts of a shelter, its bench and its board.
      ...STOPS.map(({ x, z }): [string, Rect] => [`shelter ${x}`, { x: [x - 3.3, x + 3.3], z: [z - 0.8, z + 0.8] }]),
      ...[...pairs(street.trees, 2), ...pairs(street.palms, 2), ...pairs(street.lanterns, 2), ...pairs(street.lamps, 3)].map(([x, z]): [string, Rect] => [`post ${x} ${z}`, grow({ x: [x, x], z: [z, z] }, 0.3)]),
    ];
    for (const piece of pieces) {
      const side = piece.z[0] < 0 ? -1 : 1;
      for (const x of piece.x) for (const z of piece.z) expect(side * z > side * kerbAt(side, x) + 0.3 && z > WALKS[0] + 0.5 && z < WALKS[1] - 0.5, at(piece)).toBe(true);
      expect(things.filter(([, thing]) => overlaps(thing, piece)).map(([name]) => name), at(piece)).toEqual([]);
    }
  });

  it('crosses no ramp, no hand rail and no bicycle rack', () => {
    const { index, attributes } = entranceHouses().solid.geometry();
    const faces = Array.from({ length: index!.count / 3 }, (_, i) => new Box3().setFromPoints([0, 1, 2].map((k) => new Vector3().fromBufferAttribute(attributes.position!, index!.getX(i * 3 + k)))));
    // The plates before the steps are part of the way, and under a roof one walks through.
    const inTheWay = faces.filter(({ min, max }) => max.y > PAVEMENT_Y + 0.06 && min.y < PAVEMENT_Y + 2.1);
    for (const piece of pieces) expect(inTheWay.filter(({ min, max }) => overlaps({ x: [min.x, max.x], z: [min.z, max.z] }, piece)).map(({ min, max }) => [...min, ...max].map((v) => +v.toFixed(1)).join(' ')), at(piece)).toEqual([]);
  });

  it.each([['west', -1], ['east', 1]] as const)('goes from end to end in the %s, without a gap', (_, side) => {
    const own = pieces.filter(({ z }) => z[0] * side > 0);
    /** Everything that hangs together with one of them. */
    const joined = (first: Rect): Rect[] => {
      const found = [first];
      for (const from of found) found.push(...own.filter((to) => !found.includes(to) && overlaps(from, to)));
      return found;
    };
    const parts = own.reduce<Rect[][]>((all, piece) => (all.some((part) => part.includes(piece)) ? all : [...all, joined(piece)]), []);
    const spans = parts.map((part) => [Math.min(...part.map(({ x }) => x[0])), Math.max(...part.map(({ x }) => x[1]))] as const).sort((a, b) => a[0] - b[0]);
    expect(spans).toHaveLength(1);
    expect(spans[0]![0]).toBeCloseTo(ROAD.x[0] + RAMP_M, 0);
    expect(spans[0]![1]).toBeCloseTo(ROAD.x[1] - RAMP_M, 0);
  });

  it('leads to the steps of A, D, E and F and to all three doors of B', () => {
    const span = (values: number[]): [number, number] => [Math.min(...values), Math.max(...values)];
    for (const points of HOUSE_HULLS.slice(0, 4)) {
      const house: Rect = { x: span(points.map(([x]) => x)), z: span(points.map(([, , z]) => z)) };
      expect(pieces.some((piece) => overlaps(grow(piece, 0.05), house)), at(house)).toBe(true);
    }
    for (const [from, to] of DOORS_B) expect(pieces.filter(({ x, z }) => x[0] > from && x[1] < to && z[0] < BLOCK_B.z[1] + 1.6), `${from}`).toHaveLength(1);
  });

  it('does not reach out of the place where people wait to cross', () => {
    const there = pieces.filter(({ x }) => x[0] < CROSSING.x && x[1] > CROSSING.x);
    expect(there.length).toBeGreaterThan(3);
    for (const piece of there) {
      const side = piece.z[0] < 0 ? -1 : 1;
      expect(Math.min(...piece.z.map((z) => side * (z - kerbAt(side, CROSSING.x)))), at(piece)).toBeGreaterThan(0.49);
    }
  });
});
