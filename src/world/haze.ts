import { Color, type IUniform } from 'three';

/** With `fog: true`: what a shader of its own needs to stand in the haze of `Lighting.tsx`, which three.js puts on all others by itself. */
export const hazeUniforms = (): Record<'fogColor' | 'fogDensity', IUniform> => ({ fogColor: { value: new Color() }, fogDensity: { value: 0 } });
/** How much of a light or of a name comes through it. */
export const THROUGH_HAZE = 'exp(-fogDensity * fogDensity * vFogDepth * vFogDepth)';
