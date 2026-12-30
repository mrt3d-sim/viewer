import { BoxGeometry, Group, Mesh, MeshStandardMaterial, ShaderLib, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { expect, it } from 'vitest';
import { placePanes, seeInside } from './windows';

it('each corner of what is painted knows how far along the car it is, closed doors too, and the cab and the floor are marked', () => {
  const part = (name: string, x: number, material: string) => {
    const mesh = new Mesh(new BoxGeometry(1, 1, 0.1), new MeshStandardMaterial({ name: material }));
    mesh.name = name;
    mesh.position.x = x;
    return mesh;
  };
  const parts = [
    part('car-shell', -0.5, 'livery.glass'),
    part('car-door-right-1a-panel', -7.5, 'livery.door-leaf'),
    part('car-nose-shell', 9, 'livery.glass'),
    part('car-interior-saloon', 2, 'interior.floor'),
    part('car-interior-saloon', 2, 'interior.window'),
  ] as const;
  const roof = part('car-shell', 0, 'livery.skirt');
  placePanes(new Group().add(parts[0], new Group().add(parts[1]), parts[2], parts[3], parts[4], roof));
  const reach = ({ geometry }: Mesh) => {
    const along = [...geometry.getAttribute('along').array];
    return [Math.min(...along), Math.max(...along)];
  };
  expect(parts.map(reach)).toEqual([[-1, 0], [-8, -7], [108.5, 109.5], [201.5, 202.5], [1.5, 2.5]]);
  expect(roof.geometry.hasAttribute('along')).toBe(false);
});

it('the shader of three.js takes every piece of it', () => {
  const { vertexShader, fragmentShader } = ShaderLib.physical;
  const shader = { uniforms: {}, vertexShader, fragmentShader } as WebGLProgramParametersWithUniforms;
  seeInside(shader, {} as WebGLRenderer);
  const main = (code: string) => code.slice(code.indexOf('void main()'));
  expect(main(shader.vertexShader)).toContain('paneAt = vec3(along,');
  const at = ['float glassy =', '#include <lights_physical_fragment>', 'vec3 outgoingLight =', 'saloon()', '#include <opaque_fragment>'].map((piece) => main(shader.fragmentShader).indexOf(piece));
  expect(at.every((place, i) => place > (at[i - 1] ?? 0)), 'the glass before the light falls on it, what is behind it after that').toBe(true);
});
