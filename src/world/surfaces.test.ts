import { ShaderLib, Texture, Vector3, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { expect, it } from 'vitest';
import { SHEEN } from './solid';
import { groundMaterial, SURFACE } from './surfaces';

it('the ground finds every place in the shader of three.js that it changes, and has a pattern for each kind', () => {
  const shader = { uniforms: {}, vertexShader: ShaderLib.lambert.vertexShader, fragmentShader: ShaderLib.lambert.fragmentShader } as WebGLProgramParametersWithUniforms;
  groundMaterial(new Texture(), new Texture(), new Vector3()).onBeforeCompile(shader, {} as WebGLRenderer);
  for (const line of ['varying vec2 vAt;', 'vAt = uv;']) expect(shader.vertexShader, 'a place three has renamed').toContain(line);
  for (const line of ['uniform sampler2D grain;', 'diffuseColor.rgb = surface(', SHEEN, 'mix(plain, diffuseColor.rgb']) expect(shader.fragmentShader, 'a place three has renamed').toContain(line);
  for (const map of ['grain', 'lanes']) expect(shader.uniforms[map]!.value.isTexture, map).toBe(true);
  const kinds = Object.entries(SURFACE).filter(([, kind]) => !shader.fragmentShader.includes(`if (kind == ${kind})`));
  expect(kinds.map(([name]) => name), 'what is left when all others have returned').toEqual(['asphalt']);
});
