import { Mesh, Raycaster, ShaderLib, Vector2, Vector3, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { PRESETS } from '../camera/presets';
import { kerbAt, RAMP_M, ROAD } from '../world/thamrin';
import { darkUnderRoad, fadeMap, groundGeometry, groundMaterial, roadOver, UNDER_ROAD } from './Ground';
import { grainMap } from './grain';
import { WELLS } from './layout';

describe('groundGeometry', () => {
  const ground = new Mesh(groundGeometry());
  ground.rotation.x = -Math.PI / 2;
  ground.updateMatrixWorld();
  const under = (x: number, z: number) => new Raycaster(new Vector3(x, 50, z), new Vector3(0, -1, 0)).intersectObject(ground).length > 0;

  it.each([
    ['the start view', PRESETS['street-a'].eye],
    ['entrance B', PRESETS['street-b'].eye],
    ['a view past the south edge of the pavement', [-300, 20, -60]],
    ['a view past the north edge', [130, 20, -90]],
  ] as [string, [number, number, number]][])('lies under %s', (_, [x, , z]) => {
    expect(under(x, z)).toBe(true);
  });

  it('leaves the stairs, escalators and lifts to the street open', () => {
    for (const { x, z } of WELLS) expect(under((x[0] + x[1]) / 2, (z[0] + z[1]) / 2), `${x} ${z}`).toBe(false);
    expect(under(30.4, -33.5), 'LFT-3').toBe(false);
    expect(under(-38.8, 21.6), 'LFT-2').toBe(false);
  });
});

it('beside the roads it has joints and stains, in metres, whatever the fade does', () => {
  const fade = fadeMap();
  const shader = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader } as WebGLProgramParametersWithUniforms;
  groundMaterial(fade).onBeforeCompile(shader, {} as WebGLRenderer);
  expect([shader.uniforms.grain!.value, shader.uniforms.roadOver]).toEqual([grainMap(), roadOver]);
  const metres = Number(/diffuseColor\.rgb \*= forecourt\(vAlphaMapUv \* ([\d.]+)\);/.exec(shader.fragmentShader)![1]);
  fade.updateMatrix();
  const [a, b] = [new Vector2(0, 0), new Vector2(3, 4)].map((at) => fade.transformUv(at));
  expect(a!.distanceTo(b!) * metres).toBeCloseTo(5);
  expect(shader.fragmentShader.indexOf('float forecourt(vec2 at)')).toBeLessThan(shader.fragmentShader.indexOf('void main()'));
});

describe('the ground under the road over the station', () => {
  const { x, z } = UNDER_ROAD;

  it('goes without light only between the kerbs, where the road has its height', () => {
    expect(x[0]).toBeGreaterThanOrEqual(ROAD.x[0] + RAMP_M);
    expect(x[1]).toBeLessThanOrEqual(ROAD.x[1] - RAMP_M);
    for (let at = x[0]; at <= x[1]; at++) {
      expect(z[0], `west kerb at ${at}`).toBeGreaterThan(kerbAt(-1, at));
      expect(z[1], `east kerb at ${at}`).toBeLessThan(kerbAt(1, at));
    }
  });

  it('is told by the shader from the rest by its place on the fade, and only while the road lies there', () => {
    const shader = { uniforms: {}, fragmentShader: ShaderLib.standard.fragmentShader } as WebGLProgramParametersWithUniforms;
    darkUnderRoad(shader);
    expect(shader.uniforms.roadOver).toBe(roadOver);
    const corners = [...shader.fragmentShader.matchAll(/vAlphaMapUv, vec2\((.+?), (.+?)\)/g)].map((found) => found.slice(1).map(Number));
    const fade = fadeMap();
    fade.updateMatrix();
    const onFade = (east: number, north: number): number[] => fade.transformUv(new Vector2(north, -east)).toArray().map((n) => expect.closeTo(n, 6) as number);
    expect(corners).toEqual([onFade(z[1], x[0]), onFade(z[0], x[1])]);
    expect(shader.fragmentShader).toMatch(/void main\(\) \{\s*if \(roadOver && /);
  });
});
