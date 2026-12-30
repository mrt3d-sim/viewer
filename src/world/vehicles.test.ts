import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Color, Matrix4, NoBlending, NormalBlending, PerspectiveCamera, ShaderLib, Vector3, type Group, type InstancedMesh, type Material, type Mesh, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { describe, expect, it } from 'vitest';
import { moment } from './drive';
import { MEASURES, vehicleFile, widest } from './testVehicles';
import { casterOf, EXTRA, Fleet, KINDS, placeOf, riddenOf, RIDERS, type Kind, type Looks, type Many } from './vehicles';

const FILES = [0, 1, 2].map((level) => resolve(process.cwd(), process.env['ASSETS_DIR'] ?? '../assets/dist', `props/vehicles.lod${level}.glb`));
const WHITE = new Color(1, 1, 1);
const MODELS = [...KINDS, ...RIDERS];
const many = Object.fromEntries(MODELS.map((model) => [model, 3])) as Many;
const some = (kind: Kind, more: Partial<Looks> = {}): Looks => ({ kind, tint: WHITE, extra: EXTRA.none, dirt: 0, ...more });

/** As the tests see a file, its buffer is one of theirs. */
async function read(file: string): Promise<{ scene: Group; size: number }> {
  const bytes = new Uint8Array(readFileSync(file));
  const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(bytes.buffer, '');
  scene.updateMatrixWorld(true);
  return { scene, size: bytes.byteLength };
}
const here = FILES.every((file) => existsSync(file));
const files = here ? await Promise.all(FILES.map(read)) : [];

describe.skipIf(!here)('the files of ../assets', () => {
  it.each(KINDS)('say of a %s what the tests know of it, and in all three sizes it is as large', (kind) => {
    for (const { scene } of files) expect(scene.getObjectByName(kind)!.userData).toEqual({ name: kind, ...MEASURES[kind] });
  });

  it.each(RIDERS)('have a %s in all three sizes, who sits on the scooter with the shoes on its footboard and is no wider than its handlebar', (who) => {
    files.forEach(({ scene }, level) => {
      const { geometry, matrixWorld } = scene.getObjectByName(who) as Mesh;
      expect(geometry.index!.count / 3).toBeLessThanOrEqual([5_000, 1_000, 200][level]!);
      const all = Array.from({ length: geometry.attributes['position']!.count }, (_, i) => new Vector3().fromBufferAttribute(geometry.attributes['position']!, i).applyMatrix4(matrixWorld));
      const span = (of: (p: Vector3) => number): [number, number] => [Math.min(...all.map(of)), Math.max(...all.map(of))];
      const [[back, front], [low, high]] = [span(({ x }) => x), span(({ y }) => y)];
      expect([back > -0.6, front < 0.6, low > 0.2, low < 0.36, high > 1.55, high < 1.8], `${level}: ${[back, front, low, high].map((v) => v.toFixed(2)).join(' ')}`).toEqual(Array(6).fill(true));
      expect(Math.max(...span(({ z }) => z).map(Math.abs)), `${level}`).toBeLessThan(MEASURES.scooter.size[1] / 2 + 0.05);
    });
  });

  it.each(KINDS)('a %s is only there wider than its body where the tests say so, and not too fine', (kind) => {
    const { x: [x0, x1], y: [y0, y1] } = widest(kind);
    files.forEach(({ scene }, level) => {
      const { geometry, matrixWorld } = scene.getObjectByName(kind) as Mesh;
      expect(geometry.index!.count / 3).toBeLessThanOrEqual([12_000, 2_500, 400][level]!);
      if (level === 2) return;
      const p = new Vector3();
      for (let i = 0; i < geometry.attributes['position']!.count; i++) {
        p.fromBufferAttribute(geometry.attributes['position']!, i).applyMatrix4(matrixWorld);
        // Handles and tyres stand out a little.
        if (Math.abs(p.z) > MEASURES[kind].body[1] / 2 + 0.05) expect([p.x > x0, p.x < x1, p.y > y0, p.y < y1], `${level}: ${p.toArray().map((v) => v.toFixed(2)).join(' ')}`).toEqual([true, true, true, true]);
      }
    });
  });

  it('come to less than 1.5 MB, with what else is new', () => {
    expect(files.reduce((sum, { size }) => sum + size, 0)).toBeLessThan(1_000_000);
  });
});

const look = (fleet: Fleet, eye: readonly [number, number, number]): void => {
  const camera = new PerspectiveCamera(50, 1.6, 0.1, 2000);
  camera.position.set(...eye);
  camera.lookAt(0, 0.9, 0);
  fleet.look(camera);
};
const draws = (fleet: Fleet, level: number): InstancedMesh[] => (fleet.levels[level]?.group.children ?? []) as InstancedMesh[];
const drawn = (fleet: Fleet, level: number): string[] => draws(fleet, level).filter(({ count }) => count > 0).map(({ name, count }) => `${count} ${name}`);

describe('the vehicles', () => {
  it('have one draw for each kind and size, and use the numbers of their file as they are', () => {
    const files = [vehicleFile(), vehicleFile()] as const;
    const fleet = new Fleet(files, many, { value: 0 }, false);
    fleet.show(fleet.finest(vehicleFile()));
    expect([0, 1, 2].map((level) => draws(fleet, level).map(({ name }) => name).filter((name) => name.startsWith('drive-')))).toEqual([0, 1, 2].map(() => MODELS.map((model) => `drive-${model}`)));
    files.forEach((file, i) => {
      for (const model of MODELS) {
        const mesh = fleet.levels[i + 1]!.group.getObjectByName(`drive-${model}`) as InstancedMesh;
        expect(mesh.geometry.getAttribute('position')).toBe((file.getObjectByName(model) as Mesh).geometry.getAttribute('position'));
      }
    });
    const ys = fleet.levels[2]!.corners('bus').map(({ y }) => y);
    expect([Math.min(...ys), Math.max(...ys)]).toEqual([expect.closeTo(0, 2), expect.closeTo(3.407, 2)]);
    fleet.dispose();
  });

  it('the glass of both finer sizes is drawn after all one sees through it, at the same places, and mixed with that also when the rest is no longer; from afar it is closed', () => {
    const [file, night] = [vehicleFile(), { value: 0 }];
    const fleet = new Fleet([file, vehicleFile()], many, night, false);
    fleet.setOpacity(1);
    look(fleet, [40, 0.9, 0]);
    fleet.add(some('van'), moment(), 1);
    fleet.add(some('scooter', { rider: { who: 'rider-man', jacket: WHITE, trousers: 0, helmet: 0 } }), { ...moment(), z: 3 }, 1);
    fleet.send();
    expect(drawn(fleet, 1)).toEqual(['1 drive-van', '1 glass-van', '1 drive-scooter', '1 drive-rider-man', '1 glass-rider-man']);
    expect(draws(fleet, 2).filter(({ name }) => name.startsWith('glass-'))).toEqual([]);
    for (const model of ['van', 'rider-man']) {
      const [body, panes] = ['drive', 'glass'].map((name) => fleet.levels[1].group.getObjectByName(`${name}-${model}`) as InstancedMesh) as [InstancedMesh, InstancedMesh];
      const corners = [body, panes].map(({ geometry }) => geometry.index!.count);
      expect([corners[1], corners[0]! + corners[1]!], 'one box of it is a window').toEqual([36, (file.getObjectByName(model) as Mesh).geometry.index!.count]);
      expect([panes.instanceMatrix === body.instanceMatrix, panes.visible, panes.renderOrder > body.renderOrder]).toEqual([true, true, true]);
      const [solid, glass] = [body, panes].map(({ material }) => material as Material) as [Material, Material];
      expect([solid.blending, glass.blending, glass.transparent, glass.depthWrite, glass.opacity]).toEqual([NoBlending, NormalBlending, true, false, 1]);
    }
  });

  it.each([
    [false, [[10, 0], [24, 0], [26, 1], [59, 1], [61, 2], [300, 2]]],
    [true, [[10, 1], [34, 1], [36, 2]]],
  ] as const)('on a phone (%s) they get coarser with the distance; the finest are drawn within 25 m, once they are there', (light, steps) => {
    const fleet = new Fleet([vehicleFile(), vehicleFile()], many, { value: 0 }, light);
    const levelAt = (far: number): number => {
      look(fleet, [far, 0.9, 0]);
      fleet.add(some('van'), moment(), 1);
      return [0, 1, 2].findIndex((level) => drawn(fleet, level).length > 0);
    };
    expect(levelAt(10), 'before the finest ones have come').toBe(1);
    if (!light) fleet.show(fleet.finest(vehicleFile()));
    for (const [far, level] of steps) expect(levelAt(far), `${far} m`).toBe(level);
    fleet.show(null);
    expect(levelAt(10)).toBe(1);
    expect(fleet.group.children, 'both files, and the shadows').toHaveLength(3);
  });

  it('a bus is as near as its nearest end', () => {
    const fleet = new Fleet([vehicleFile(), vehicleFile()], many, { value: 0 }, false);
    fleet.show(fleet.finest(vehicleFile()));
    look(fleet, [0, 0.9, 28]);
    fleet.add(some('van'), moment(), 1);
    fleet.add(some('bus', { extra: EXTRA.kota }), moment(), 1);
    expect([0, 1, 2].map((level) => drawn(fleet, level))).toEqual([['1 drive-bus'], ['1 drive-van'], []]);
  });

  it('each has its shadow, and who is behind the camera is not drawn', () => {
    const fleet = new Fleet([vehicleFile(), vehicleFile()], many, { value: 0 }, false);
    look(fleet, [0, 0.9, 28]);
    const at = (z: number) => ({ ...moment(), z });
    fleet.add(some('van'), at(0), 1);
    fleet.add(some('van'), at(60), 1);
    // Not there yet.
    fleet.add(some('van'), at(-5), 0);
    expect([drawn(fleet, 1), fleet.shades.mesh.count]).toEqual([['1 drive-van'], 1]);
    look(fleet, [0, 0.9, 28]);
    fleet.add(some('scooter', { rider: { who: 'rider-man', jacket: WHITE, trousers: 0, helmet: 0 } }), at(0), 1);
    expect(fleet.shades.mesh.geometry.getAttribute('high').getW(0), 'one shadow, as high as who rides it').toBeCloseTo(1.7, 1);
  });

  it('keep for the shader how far they have rolled, how they steer, lean and dip, their paint, lamps, kind, extra, speed and dirt; a scooter leans with all it has, and its rider with it', () => {
    const fleet = new Fleet([vehicleFile(), vehicleFile()], many, { value: 0 }, false);
    look(fleet, [40, 0.9, 0]);
    const now = { ...moment(), gone: 12, speed: 7, steer: 0.2, lean: 0.1, dip: 0.05, brakes: 1 };
    const mesh = (model: string): InstancedMesh => fleet.levels[1].group.getObjectByName(`drive-${model}`) as InstancedMesh;
    const row = (model: string, name: string): number[] => {
      const all = mesh(model).geometry.getAttribute(name);
      return Array.from({ length: all.itemSize }, (_, k) => +all.getComponent(0, k).toFixed(3));
    };
    const rider = { who: 'rider-woman', jacket: new Color(0.25, 0.5, 0.75), trousers: 0x272c3a, helmet: 0xc9cacb } as const;
    for (const [kind, extra, lean, more] of [['sedan', EXTRA.taxi, 0.1, {}], ['scooter', EXTRA.box, 0, { rider }]] as const) {
      fleet.add(some(kind, { tint: new Color(0.5, 0.25, 0.125), extra, dirt: 0.75, ...more }), now, 1);
      expect(['drive', 'paint', 'which'].map((name) => row(kind, name))).toEqual([[12, 0.2, lean, 0.05], [0.5, 0.25, 0.125, 1], [KINDS.indexOf(kind), extra, 7, 0.75]]);
    }
    expect(['drive', 'paint', 'which'].map((name) => row('rider-woman', name)), 'his colours').toEqual([[0x272c3a, 0xc9cacb, 0, 0], [0.25, 0.5, 0.75, 0], [MODELS.indexOf('rider-woman'), EXTRA.none, 0, 0]]);
    const place = (model: string): number[] => Array.from(mesh(model).instanceMatrix.array.slice(0, 16));
    look(fleet, [40, 0.9, 0]);
    fleet.add(some('van', { parked: true }), now, 1);
    expect(row('van', 'paint')[3], 'below 0: no lamp is on, and nobody sits in it').toBe(-1);
    fleet.add(some('scooter', { rider }), now, 1);
    expect(place('rider-woman')).toEqual(place('scooter'));
    const upwards = (model: string): number[] => place(model).slice(4, 7).map((v) => +v.toFixed(3) + 0);
    expect([upwards('scooter'), upwards('van')], 'to its right; of a car only the body leans').toEqual([[0, 0.995, 0.1], [0, 1, 0]]);
    expect(mesh('rider-man').count).toBe(0);
  });

  it('every change of the shader finds its place in that of three.js', () => {
    const fleet = new Fleet([vehicleFile(), vehicleFile()], many, { value: 0 }, false);
    fleet.show(fleet.finest(vehicleFile()));
    const materials = [0, 1, 2].map((level) => [...new Set(draws(fleet, level).map(({ material }) => material as Material))]);
    expect(materials.map((all) => all.map((material) => material.customProgramCacheKey()))).toEqual([['vehicle spokes', 'vehicle glass'], ['vehicle closed', 'vehicle glass'], ['vehicle closed']]);
    for (const material of materials.flat()) {
      const { vertexShader, fragmentShader } = ShaderLib.lambert;
      const shader = { uniforms: {}, vertexShader, fragmentShader } as unknown as WebGLProgramParametersWithUniforms;
      material.onBeforeCompile(shader, null as unknown as WebGLRenderer);
      for (const code of ['attribute vec4 drive', 'vLook = ', 'objectNormal = driven(', 'transformed = ', 'part == 8 && paint.a < 0.0', 'finish == 0 && vColor.g > 0.55']) expect(shader.vertexShader).toContain(code);
      for (const code of ['varying vec3 vWheel', 'vec3 around(', 'int finish', 'reflectedLight.directDiffuse /', 'totalEmissiveRadiance += shines', 'if (vLook.y >= 0.0)']) expect(shader.fragmentShader).toContain(code);
      expect(shader.fragmentShader, 'its glow is the lamps').not.toContain('#include <emissivemap_fragment>');
      const look = material.customProgramCacheKey().split(' ')[1];
      expect([shader.fragmentShader.includes('held = 0.93'), shader.fragmentShader.includes('held = 1.0 - 0.75'), material.alphaToCoverage]).toEqual([look === 'glass', look === 'spokes', look === 'spokes']);
    }
  });
});

it('a vehicle stands with its front to where it goes, higher on the way up, and lower on the right when it leans to the right', () => {
  const place = new Matrix4().fromArray(placeOf({ ...moment(), x: 5, y: 1, z: 7, dx: 0, dz: 1, slope: 0.1 }, 1, 0.2, new Float32Array(16)));
  const at = (x: number, y: number, z: number): number[] => new Vector3(x, y, z).applyMatrix4(place).toArray().map((v) => +v.toFixed(2));
  expect(at(0, 0, 0)).toEqual([5, 1, 7]);
  // It looks to +z, so its right is −x.
  expect(at(2, 0, 0)).toEqual([5, 1.2, 9]);
  expect(at(0, 0, 1)).toEqual([4.02, 0.8, 7]);
  expect(at(0, 1, 0)).toEqual([4.8, 1.98, expect.closeTo(6.9, 1)]);
  expect(place.determinant()).toBeGreaterThan(0);
});

it('its shadow is that of its body, and of what stands on that', () => {
  const fleet = new Fleet([vehicleFile(), vehicleFile()], many, { value: 0 }, false);
  for (const kind of KINDS.slice(0, -1)) {
    const { low: [, long, wide, sill], high, under } = casterOf(fleet.levels[2].corners(kind), MEASURES[kind]);
    const { size: [length, , top], body: [, narrow] } = MEASURES[kind];
    expect(long, kind).toBeGreaterThan(0.47 * length);
    expect(long, kind).toBeLessThan(0.5 * length + 0.01);
    expect(wide, kind).toBeLessThan(narrow / 2);
    expect(high![3], kind).toBeCloseTo(top - 0.02);
    expect([under > 0.1, sill > under, sill < top], kind).toEqual([true, true, true]);
  }
  const { low, high } = riddenOf(fleet.levels[2].corners('scooter'), fleet.levels[2].corners('rider-man'));
  expect([low[1] > 0.45 * MEASURES.scooter.size[0], low[2] < 0.2, high![1] < 0.35, high![2] < 0.3, high![3]], 'narrow, with somebody on it').toEqual([true, true, true, true, expect.closeTo(1.7, 2)]);
});
