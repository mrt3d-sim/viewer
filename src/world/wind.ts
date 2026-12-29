import { MathUtils } from 'three';
import { WIND } from '../scene/skyLook';

/**
 * One wind for all that moves in it: gusts go over the street the way the clouds go, so many metres a second, with lulls between them. After `GUSTS_S` seconds they come again in the same order.
 * Decoration: all numbers are an `assumption`.
 */
const GUST_M_S = 9;
export const GUSTS_S = 120;
/** The gusts are waves on top of each other: how often each comes in `GUSTS_S`, how strong it is, and where it begins. */
const WAVES = [[5, 0.5, 0], [8, 0.32, 1.3], [13, 0.22, 4]] as const;
const [LULL, FULL] = [-0.15, 0.85];

/** 0 in a lull to 1 in a gust, at a place in metres. */
export function gustAt(x: number, z: number, seconds: number): number {
  const t = (2 * Math.PI * (seconds - (x * WIND.x + z * WIND.y) / GUST_M_S)) / GUSTS_S;
  return MathUtils.smoothstep(WAVES.reduce((sum, [often, strong, from]) => sum + strong * Math.sin(often * t + from), 0), LULL, FULL);
}

/** The same for a shader, whose seconds begin anew after a whole number of `GUSTS_S`. */
export const GUST = /* glsl */ `
  float gustAt(vec2 at, float seconds) {
    float t = ${((2 * Math.PI) / GUSTS_S).toFixed(8)} * (seconds - dot(at, vec2(${WIND.x.toFixed(3)}, ${WIND.y.toFixed(3)})) / ${GUST_M_S.toFixed(1)});
    return smoothstep(${LULL.toFixed(2)}, ${FULL.toFixed(2)}, ${WAVES.map(([often, strong, from]) => `${strong.toFixed(2)} * sin(${often.toFixed(1)} * t + ${from.toFixed(2)})`).join(' + ')});
  }`;
