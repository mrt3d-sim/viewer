import { describe, expect, it } from 'vitest';
import type { P3 } from '../world/solid';
import { Obstacles } from './obstacles';
import { obstaclesOf } from './pieces';

/** Whether somebody thin and small finds room at a height; as a piece of a drawing is given: its corners, and its triangles by their numbers. */
const roomIn = (corners: readonly P3[], triangles: readonly number[]) => {
  const world = new Obstacles(obstaclesOf('it', { corners, triangles }));
  return ([x, y, z]: P3): boolean => !world.inTheWay(x, y - 0.2, z, { r: 0.05, tall: 0.25 });
};

describe('a piece that is drawn, as what one cannot walk through', () => {
  it('an upright triangle is no higher than it is drawn', () => {
    const room = roomIn([[0, 0, 0], [2, 0, 0], [0, 2, 0]], [0, 1, 2]);
    expect([room([1.9, 0.4, 0]), room([0.1, 1.5, 0]), room([1, 0.7, 0]), room([1, 1.3, 0])]).toEqual([true, false, false, true]);
  });

  it('a slab that slopes is where it is drawn, not over or under it', () => {
    const room = roomIn([[0, 0, 0], [4, 4, 0], [4, 4, 2], [0, 0, 2]], [0, 1, 2, 0, 2, 3]);
    expect([room([2, 1.98, 1]), room([2, 1.2, 1]), room([2, 2.8, 1])]).toEqual([false, true, true]);
  });

  it('one can go behind a bent sheet, not into a block without a bottom', () => {
    const [low, high]: P3[][] = [0, 2].map((y) => [[0, y, 0], [2, y, 0], [2, y, 2], [0, y, 2]]);
    const corners = [...low!, ...high!];
    const wall = (a: number, b: number): number[] => [a, b + 4, b, a, a + 4, b + 4];
    const top = [4, 6, 5, 4, 7, 6];
    expect(roomIn(corners, [...wall(0, 1), ...wall(1, 2)])([1, 1, 1]), 'two walls').toBe(true);
    expect(roomIn(corners, [...wall(0, 1), ...wall(1, 2), ...wall(2, 3), ...wall(3, 0), ...top])([1, 1, 1]), 'four walls and a top').toBe(false);
  });
});
