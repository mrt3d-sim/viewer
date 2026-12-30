import { BoxGeometry, Group, Mesh, MeshStandardMaterial, ShaderLib, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { expect, it } from 'vitest';
import { placePanes, seeInside } from './windows';

it('each corner of a pane knows how far along the car it is, closed doors too, but nobody looks into the cab', () => {
  const part = (name: string, x: number, material: string) => {
    const mesh = new Mesh(new BoxGeometry(1, 1, 0.1), new MeshStandardMaterial({ name: material }));
    mesh.name = name;
    mesh.position.x = x;
    return mesh;
  };
  const [shell, leaf, nose, roof] = [part('car-shell', -0.5, 'livery.glass'), part('car-door-right-1a-panel', -7.5, 'livery.door-leaf'), part('car-nose-shell', 9, 'livery.glass'), part('car-shell', 0, 'livery.skirt')];
  placePanes(new Group().add(shell, new Group().add(leaf), nose, roof));
  const reach = ({ geometry }: Mesh) => {
    const along = [...geometry.getAttribute('along').array];
    return [Math.min(...along), Math.max(...along)];
  };
  expect([shell, leaf].map(reach)).toEqual([[-1, 0], [-8, -7]]);
  expect(Math.min(...reach(nose)), 'the shader lets nothing through from 20 m on').toBeGreaterThan(20);
  expect(roof.geometry.hasAttribute('along')).toBe(false);
});

it('the shader of three.js takes every piece of it', () => {
  const { vertexShader, fragmentShader } = ShaderLib.physical;
  const shader = { uniforms: {}, vertexShader, fragmentShader } as WebGLProgramParametersWithUniforms;
  seeInside(shader, {} as WebGLRenderer);
  const main = (code: string) => code.slice(code.indexOf('void main()'));
  expect(main(shader.vertexShader)).toContain('paneAt = vec3(along,');
  const [glass, spots, room] = ['glassy = pane', 'indirectSpecular *=', 'saloon()'].map((piece) => main(shader.fragmentShader).indexOf(piece)) as [number, number, number];
  expect([glass > 0, spots > glass, room > spots], 'one after the other').toEqual([true, true, true]);
});
