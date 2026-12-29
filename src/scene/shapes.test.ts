import { expect, it } from 'vitest';
import { box } from './shapes';

/** How many of its corners look along no axis: those of a round edge. */
const round = (g: ReturnType<typeof box>): number => {
  const { normal } = g.attributes;
  return Array.from({ length: normal!.count }, (_, i) => Math.max(...[normal!.getX(i), normal!.getY(i), normal!.getZ(i)].map(Math.abs))).filter((most) => most < 0.99).length;
};

it('the boxes of the station have blunt edges, sheets and strips have none, and both can be merged', () => {
  expect(round(box([0, 0, 0], [1, 1, 0.3]))).toBeGreaterThan(20);
  expect(round(box([0, 0, 0], [1, 1, 0.01]))).toBe(0);
  expect(round(box([0, 0, 0], [1, 1, 0.3], false))).toBe(0);
  for (const g of [box([0, 0, 0], [1, 1, 0.3]), box([0, 0, 0], [1, 1, 0.01])]) {
    expect(g.index).not.toBeNull();
    g.computeBoundingBox();
    expect(g.boundingBox!.max.toArray().map((v) => Math.round(v * 1000) / 1000).slice(0, 2)).toEqual([1, 1]);
  }
});
