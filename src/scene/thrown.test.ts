import { Group, Matrix4, OrthographicCamera, ShaderLib, SrcColorFactor, ZeroFactor, type ShadowMaterial, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { expect, it } from 'vitest';
import { PeopleShades, Sight, ThingShades, thrownBy } from './thrown';

const things = new ThingShades('things', 4);
const people = new PeopleShades('people', 4);

it.each([things, people])('%#: finds the places in the shader of three, and multiplies what lies there by what is left of the light', ({ mesh }) => {
  const material = mesh.material as ShadowMaterial;
  const shader = { uniforms: {}, vertexShader: ShaderLib.shadow.vertexShader, fragmentShader: ShaderLib.shadow.fragmentShader } as WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, {} as WebGLRenderer);
  for (const line of ['attribute vec4 more;', 'vec3 transformed = ground(']) expect(shader.vertexShader).toContain(line);
  for (const line of ['vec3 thrown() {', 'mix(vec3(1.0), thrown(), opacity', 'gl_FragColor.rgb = mix(vec3(1.0), gl_FragColor.rgb, exp(']) expect(shader.fragmentShader).toContain(line);
  expect(shader.fragmentShader).not.toContain('getShadowMask() )');
  expect(shader.uniforms['from'], 'the light of the hour').toBe(thrownBy.from);
  expect(shader.fragmentShader, 'where a map has shade it adds none').toContain('* sunShadow();');
  expect([material.blendSrc, material.blendDst]).toEqual([ZeroFactor, SrcColorFactor]);
});

it('two kinds take two programs', () => {
  const [a, b] = [things, people].map(({ mesh }) => (mesh.material as ShadowMaterial).customProgramCacheKey());
  expect(a).not.toBe(b);
});

it('holds who was added since it was emptied, and hides when nobody was', () => {
  things.mesh.count = 0;
  things.add(new Matrix4().setPosition(1, 2, 3).elements, { low: [0, 2, 1, 1.5], under: 0.2 });
  things.add(new Matrix4().elements, { low: [0, 1, 0.5, 1], high: [0.5, 0.2, 0.2, 2], under: 0, dense: 0.5 });
  things.send();
  expect([things.mesh.count, things.mesh.visible]).toEqual([2, true]);
  const row = (name: string, i: number): number[] => ['getX', 'getY', 'getZ', 'getW'].map((get) => +(things.mesh.geometry.getAttribute(name)[get as 'getX'](i)).toFixed(3));
  expect([row('low', 0), row('high', 0), row('more', 0)]).toEqual([[0, 2, 1, 1.5], [0, 0, 0, 0], [0.2, 1, 0, 0]]);
  expect([row('low', 1), row('high', 1), row('more', 1)]).toEqual([[0, 1, 0.5, 1], [0.5, 0.2, 0.2, 2], [0, 0.5, 0, 0]]);
  things.mesh.count = 0;
  things.send();
  expect(things.mesh.visible).toBe(false);
});

it('sees what is long while its end is in the picture, though its middle is not', () => {
  const camera = new OrthographicCamera(-10, 10, 10, -10, 1, 100);
  camera.position.set(0, 50, 0);
  camera.lookAt(0, 0, 0);
  const sight = new Sight();
  sight.look(camera, new Group());
  expect([sight.has(9, 0, 0), sight.has(18, 0, 0), sight.has(18, 0, 0, 1, 7)]).toEqual([true, false, true]);
});
