import { expect, it } from 'vitest';
import { WIND } from '../scene/skyLook';
import { gustAt, GUSTS_S } from './wind';

it('gusts and lulls take turns, go over the street with the wind, and begin anew without a jump', () => {
  const here = Array.from({ length: GUSTS_S }, (_, t) => gustAt(0, 0, t));
  expect(here.filter((g) => g > 0.6).length, 'seconds of gusts').toBeGreaterThan(10);
  expect(here.filter((g) => g < 0.1).length, 'seconds of lulls').toBeGreaterThan(20);
  // Nine metres on, a second later.
  for (const t of [3, 40, 77]) expect(gustAt(9 * WIND.x, 9 * WIND.y, t + 1)).toBeCloseTo(gustAt(0, 0, t));
  expect(gustAt(12, -40, 1000 * GUSTS_S + 7)).toBeCloseTo(gustAt(12, -40, 7));
});
