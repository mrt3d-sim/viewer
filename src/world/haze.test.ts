import { expect, it } from 'vitest';
import { water } from './fountain';
import { glows } from './glow';
import { hazeUniforms } from './haze';
import { createLabels } from './Labels';

/** three.js puts the haze of the scene into its own materials; a shader of our own has to ask for it. */
it.each([
  ['the glow of the lamps', () => glows([])],
  ['the jets of water', () => water(true).jets],
  ['the names of the buildings', () => createLabels([], 'id').mesh],
])('%s stand in the haze like everything else', (_, make) => {
  const { material } = make();
  expect(material.fog).toBe(true);
  expect(Object.keys(material.uniforms)).toEqual(expect.arrayContaining(Object.keys(hazeUniforms())));
  expect(material.vertexShader).toMatch(/vFogDepth = -\w+\.z;/);
  expect(material.fragmentShader).toMatch(/\* exp\(-fogDensity|#include <fog_fragment>/);
});
