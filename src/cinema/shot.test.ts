import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { GROUND_Y } from '../scene/Ground';
import { COLUMN, POND } from '../world/fountain';
import { cinemaPose, MIDDLE, MOVE_S, SHOT_S } from './shot';

const DT = 1 / 60;
const less = (a: readonly number[], b: readonly number[]): number[] => a.map((v, i) => v - b[i]!);
const length = (v: readonly number[]): number => Math.hypot(...v);

describe('the shot at the roundabout', () => {
  it('goes round the middle of the pond, over the ground', () => {
    expect(MIDDLE).toEqual([POND.x, GROUND_Y, POND.z]);
    const bearing = (t: number): number => {
      const [x, , z] = less(cinemaPose(t, false).eye, MIDDLE);
      return (Math.atan2(z!, x!) * 180) / Math.PI;
    };
    expect([bearing(0), bearing(8)]).toEqual([expect.closeTo(82), expect.closeTo(147)]);
  });

  it('ends past the column, high over the road, and looks north along it', () => {
    const { eye, target } = cinemaPose(SHOT_S, false);
    expect(eye[0]).toBeGreaterThan(POND.x + 10);
    expect(eye[1]).toBeGreaterThan(GROUND_Y + 40);
    expect(Math.abs(eye[2])).toBeLessThan(15);
    const [north, down, east] = less(target, eye);
    expect(Math.abs(east! / north!)).toBeLessThan(0.1);
    expect(down).toBeLessThan(0);
  });

  it.each([
    [false, 2.39],
    [true, 0.8],
  ])('never shows the bare top of the column, and keeps clear of it (upright %s)', (upright, aspect) => {
    const camera = new PerspectiveCamera();
    camera.aspect = aspect;
    for (let t = 0; t <= SHOT_S; t += 0.1) {
      const { eye, target, fov } = cinemaPose(t, upright);
      camera.position.set(...eye);
      camera.lookAt(...target);
      camera.fov = fov;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      const { x, y, z } = new Vector3(POND.x, GROUND_Y + COLUMN.top, POND.z).project(camera);
      expect(z > 1 || Math.abs(x) > 1.02 || Math.abs(y) > 1.02, `second ${t.toFixed(1)}: ${x.toFixed(2)} ${y.toFixed(2)}`).toBe(true);
      expect(Math.hypot(eye[0] - POND.x, eye[2] - POND.z), `second ${t.toFixed(1)}`).toBeGreaterThan(14);
    }
  });

  it.each([false, true])('is one move: neither the speed nor the turn jumps, and it ends at rest (upright %s)', (upright) => {
    const eyes: number[][] = [];
    const views: number[][] = [];
    for (let t = 0; t < MOVE_S + 3 * DT; t += DT) {
      const { eye, target } = cinemaPose(t, upright);
      const view = less(target, eye);
      eyes.push(eye);
      views.push(view.map((v) => (v / length(view)) * (180 / Math.PI)));
    }
    const steps = (list: number[][]): number[][] => list.slice(1).map((v, i) => less(v, list[i]!).map((d) => d / DT));
    const jumps = (list: number[][]): number => Math.max(...steps(list).slice(1).map((v, i) => length(less(v, steps(list)[i]!)) / DT));
    expect(jumps(eyes), 'metres a second, each second').toBeLessThan(2.5);
    expect(jumps(views), 'degrees a second, each second').toBeLessThan(2.5);
    expect(length(steps(eyes).at(-1)!)).toBe(0);
    expect(cinemaPose(SHOT_S, upright)).toEqual(cinemaPose(MOVE_S, upright));
    expect(SHOT_S - MOVE_S).toBe(2);
  });
});
