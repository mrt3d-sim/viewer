import { ShaderLib, Texture, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { expect, it } from 'vitest';
import { SHEEN } from './solid';
import { groundMaterial, SURFACE } from './surfaces';

it('the ground finds every place in the shader of three.js that it changes, and has a pattern for each kind but the plain one', () => {
  const shader = { uniforms: {}, vertexShader: ShaderLib.lambert.vertexShader, fragmentShader: ShaderLib.lambert.fragmentShader } as WebGLProgramParametersWithUniforms;
  groundMaterial(new Texture()).onBeforeCompile(shader, {} as WebGLRenderer);
  for (const line of ['varying vec2 vAt;', 'vAt = uv;']) expect(shader.vertexShader, 'a place three has renamed').toContain(line);
  for (const line of ['uniform sampler2D grain;', 'diffuseColor.rgb = surface(', SHEEN, 'mix(plain, diffuseColor.rgb']) expect(shader.fragmentShader, 'a place three has renamed').toContain(line);
  expect(shader.uniforms['grain']!.value.isTexture).toBe(true);
  const { plain, ...patterned } = SURFACE;
  expect([plain, ...Object.values(patterned)].filter((kind) => !shader.fragmentShader.includes(`if (kind == ${kind}) return`))).toEqual([plain]);
});
