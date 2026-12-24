import { describe, expect, it } from 'vitest';
import { GROUND_Y } from '../scene/Ground';
import { POND } from '../world/fountain';
import { cinemaMinute, cinemaPose, MIDDLE, MOVE_S, SHOT_S } from './shot';

const DT = 1 / 60;
const less = (a: readonly number[], b: readonly number[]): number[] => a.map((v, i) => v - b[i]!);
const length = (v: readonly number[]): number => Math.hypot(...v);

describe('the shot at the roundabout', () => {
  it('goes round the middle of the pond, over the ground', () => {
    expect(MIDDLE).toEqual([POND.x, GROUND_Y, POND.z]);
  });

  it.each([
    [0, 82, 60, 5, [-390.5, 24.7, 3], 27, 44],
    [14, 176, 78, 14, [-390.5, 27.2, 3], 31, 48],
    [24, 186, 88, 50, [-232, 23.2, 0], 35, 52],
  ] as const)('second %i: where the owner tried it', (at, bearing, out, up, target, wide, tall) => {
    const pose = cinemaPose(at, false);
    const [x, y, z] = less(pose.eye, MIDDLE) as [number, number, number];
    expect((((Math.atan2(z, x) * 180) / Math.PI) + 360) % 360).toBeCloseTo(bearing);
    expect([Math.hypot(x, z), y, pose.fov]).toEqual([out, up, wide].map((v) => expect.closeTo(v)));
    expect(pose.target).toEqual(target.map((v) => expect.closeTo(v)));
    expect(cinemaPose(at, true)).toEqual({ ...pose, fov: expect.closeTo(tall) });
  });

  it('is one move: neither the speed nor the turn jumps, and it ends at rest', () => {
    const eyes: number[][] = [];
    const views: number[][] = [];
    for (let t = -DT; t < MOVE_S + 3 * DT; t += DT) {
      const { eye, target } = cinemaPose(t, false);
      const view = less(target, eye);
      eyes.push(eye);
      views.push(view.map((v) => (v / length(view)) * (180 / Math.PI)));
    }
    // From the first moving picture on: the shot begins in motion, behind the black.
    const steps = (list: number[][]): number[][] => list.slice(2).map((v, i) => less(v, list[i + 1]!).map((d) => d / DT));
    const jumps = (list: number[][]): number => Math.max(...steps(list).slice(1).map((v, i) => length(less(v, steps(list)[i]!)) / DT));
    expect(jumps(eyes), 'metres a second, each second').toBeLessThan(2);
    expect(jumps(views), 'degrees a second, each second').toBeLessThan(2);
    expect(length(steps(eyes).at(-1)!)).toBe(0);
    expect(cinemaPose(SHOT_S, false)).toEqual(cinemaPose(MOVE_S, false));
    expect(SHOT_S - MOVE_S).toBe(2);
  });

  it('is lit from 17:42 to 18:06', () => {
    expect([-1, 0, 12, MOVE_S, SHOT_S].map(cinemaMinute)).toEqual([1062, 1062, 1074, 1086, 1086]);
  });
});
