import { MathUtils } from 'three';
import { expect, it } from 'vitest';
import { WIND } from '../scene/skyLook';
import { GUST, gustAt, GUSTS_S } from './wind';

it('gusts and lulls take turns, go over the street with the wind, and begin anew without a jump', () => {
  const here = Array.from({ length: GUSTS_S }, (_, t) => gustAt(0, 0, t));
  expect(here.filter((g) => g > 0.6).length, 'seconds of gusts').toBeGreaterThan(10);
  expect(here.filter((g) => g < 0.1).length, 'seconds of lulls').toBeGreaterThan(20);
  // Nine metres on, a second later.
  for (const t of [3, 40, 77]) expect(gustAt(9 * WIND.x, 9 * WIND.y, t + 1)).toBeCloseTo(gustAt(0, 0, t));
  expect(gustAt(12, -40, 1000 * GUSTS_S + 7)).toBeCloseTo(gustAt(12, -40, 7));
});

it('in the shaders blows the same wind', () => {
  // The few words of GLSL in it, said in JavaScript.
  const lines = GUST.match(/float t = (.*);\s*return (.*);/)!.slice(1).map((line) => line.replace(/dot\(at, vec2\((.*?), (.*?)\)\)/, '(x * $1 + z * $2)').replaceAll('sin(', 'Math.sin('));
  const inShader = new Function('x', 'z', 'seconds', 'smoothstep', `const t = ${lines[0]}; return ${lines[1]};`) as (x: number, z: number, seconds: number, smoothstep: (from: number, to: number, x: number) => number) => number;
  const step = (from: number, to: number, x: number): number => MathUtils.smoothstep(x, from, to);
  for (let t = 0; t < GUSTS_S; t += 1.7) expect(inShader(40 - t, 3 * t, t, step), `at ${t}`).toBeCloseTo(gustAt(40 - t, 3 * t, t), 3);
});
