import { MeshLambertMaterial, MeshStandardMaterial, NoBlending, NormalBlending, ShaderLib, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { expect, it } from 'vitest';
import { endInSky, SKY, skyUniforms } from './skyLook';
import { comeIn } from './warmUp';

it.each([['lambert', MeshLambertMaterial], ['standard', MeshStandardMaterial]] as const)('a %s material ends in the sky of the hour, keeps what was its own and stays opaque', (kind, Kind) => {
  const material = new Kind();
  material.onBeforeCompile = (shader) => void (shader.fragmentShader += '// its own');
  const other = new Kind();
  for (const m of [material, other]) endInSky(m);
  const shader = { uniforms: {}, vertexShader: ShaderLib[kind].vertexShader, fragmentShader: ShaderLib[kind].fragmentShader } as WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, {} as WebGLRenderer);
  expect(shader.vertexShader, 'a place three has renamed').toContain('vWay = (modelMatrix');
  for (const line of [SKY, 'mix(skyLook(', 'gl_FragColor.a = opacity;', '// its own']) expect(shader.fragmentShader, 'a place three has renamed').toContain(line);
  expect(shader.uniforms['skyZenith'], 'the same one, not a copy').toBe(skyUniforms.skyZenith);
  expect(material.customProgramCacheKey(), 'two shaders under one key').not.toBe(other.customProgramCacheKey());
});

it('what comes in softly is mixed with what is behind it only on the way', () => {
  const material = new MeshLambertMaterial({ transparent: true });
  const at = (opacity: number) => (comeIn(material, opacity), [material.opacity, material.blending]);
  expect([at(0), at(0.5), at(1)]).toEqual([[0, NormalBlending], [0.5, NormalBlending], [1, NoBlending]]);
});
