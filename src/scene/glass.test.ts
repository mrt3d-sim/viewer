import { ShaderLib, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { expect, it } from 'vitest';
import { mirrorTwice, mirrorWhole } from './glass';

it('what a pane mirrors is taken out of the thinned light once, just before the colour goes to the picture', () => {
  const { fragmentShader } = ShaderLib.physical;
  const shader = { fragmentShader } as WebGLProgramParametersWithUniforms;
  mirrorWhole(shader, {} as WebGLRenderer);
  const at = (text: string) => shader.fragmentShader.indexOf(text);
  expect(at('vec3 totalSpecular =')).toBeGreaterThan(-1);
  expect(at('vec3 outgoingLight =')).toBeGreaterThan(at('vec3 totalSpecular ='));
  expect(at('float whole = mix(diffuseColor.a, 1.0, shine);')).toBeGreaterThan(at('vec3 outgoingLight ='));
  expect(at('#include <opaque_fragment>')).toBeGreaterThan(at('diffuseColor.a = whole;'));
  expect(shader.fragmentShader.split('float shine').length).toBe(2);
  mirrorTwice(shader, {} as WebGLRenderer);
  expect(at('material.specularColorBlended *= 2.0;'), 'both faces, before the light falls on them').toBeGreaterThan(at('#include <lights_physical_fragment>'));
  expect(at('#include <lights_fragment_begin>')).toBeGreaterThan(at('material.specularColorBlended *= 2.0;'));
});
