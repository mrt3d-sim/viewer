import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Color, Matrix4, PerspectiveCamera, ShaderLib, Vector3, type Group, type InstancedMesh, type Mesh, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { describe, expect, it } from 'vitest';
import { moment } from './drive';
import { MEASURES, vehicleFile, widest } from './testVehicles';
import { casterOf, EXTRA, Fleet, KINDS, placeOf, type Kind } from './vehicles';

const FILES = [0, 1, 2].map((level) => resolve(process.cwd(), process.env['ASSETS_DIR'] ?? '../assets/dist', `props/vehicles.lod${level}.glb`));
const WHITE = new Color(1, 1, 1);
const many = Object.fromEntries(KINDS.map((kind) => [kind, 3])) as Record<Kind, number>;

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
const drawn = (fleet: Fleet, level: number): string[] => (fleet.levels[level]?.group.children as InstancedMesh[] | undefined ?? []).filter(({ count }) => count > 0).map(({ name, count }) => `${count} ${name}`);

describe('the vehicles', () => {
  it('have one draw for each kind and size, and use the numbers of their file as they are', () => {
    const files = [vehicleFile(), vehicleFile()] as const;
    const fleet = new Fleet(files, many, { value: 0 }, false);
    fleet.show(fleet.finest(vehicleFile()));
    expect(fleet.levels.map((level) => level!.group.children.map(({ name }) => name))).toEqual([0, 1, 2].map(() => KINDS.map((kind) => `drive-${kind}`)));
    files.forEach((file, i) => {
      for (const kind of KINDS) {
        const mesh = fleet.levels[i + 1]!.group.getObjectByName(`drive-${kind}`) as InstancedMesh;
        expect(mesh.geometry.getAttribute('position')).toBe((file.getObjectByName(kind) as Mesh).geometry.getAttribute('position'));
      }
    });
    const ys = fleet.levels[2]!.corners('bus').map(({ y }) => y);
    expect([Math.min(...ys), Math.max(...ys)]).toEqual([expect.closeTo(0, 2), expect.closeTo(3.407, 2)]);
    fleet.dispose();
  });

  it.each([
    [false, [[10, 0], [24, 0], [26, 1], [59, 1], [61, 2], [300, 2]]],
    [true, [[10, 1], [34, 1], [36, 2]]],
  ] as const)('on a phone (%s) they get coarser with the distance; the finest are drawn within 25 m, once they are there', (light, steps) => {
    const fleet = new Fleet([vehicleFile(), vehicleFile()], many, { value: 0 }, light);
    const levelAt = (far: number): number => {
      look(fleet, [far, 0.9, 0]);
      fleet.add('van', moment(), 1, WHITE, EXTRA.none);
      return [0, 1, 2].findIndex((level) => drawn(fleet, level).length > 0);
    };
    expect(levelAt(10), 'before the finest ones have come').toBe(1);
    if (!light) fleet.show(fleet.finest(vehicleFile()));
    for (const [far, level] of steps) expect(levelAt(far), `${far} m`).toBe(level);
    fleet.show(null);
    expect(levelAt(10)).toBe(1);
  });

  it('a bus is as near as its nearest end', () => {
    const fleet = new Fleet([vehicleFile(), vehicleFile()], many, { value: 0 }, false);
    fleet.show(fleet.finest(vehicleFile()));
    look(fleet, [0, 0.9, 28]);
    fleet.add('van', moment(), 1, WHITE, EXTRA.none);
    fleet.add('bus', moment(), 1, WHITE, EXTRA.kota);
    expect([0, 1, 2].map((level) => drawn(fleet, level))).toEqual([['1 drive-bus'], ['1 drive-van'], []]);
  });

  it('each has its shadow, and who is behind the camera is not drawn', () => {
    const fleet = new Fleet([vehicleFile(), vehicleFile()], many, { value: 0 }, false);
    look(fleet, [0, 0.9, 28]);
    const at = (z: number) => ({ ...moment(), z });
    expect(fleet.add('van', at(0), 1, WHITE, EXTRA.none)).not.toBeNull();
    expect(fleet.add('van', at(60), 1, WHITE, EXTRA.none)).toBeNull();
    expect(fleet.add('van', at(-5), 0, WHITE, EXTRA.none), 'not there yet').toBeNull();
    expect(fleet.shades.mesh.count).toBe(1);
  });

  it('keep for the shader how far they have rolled, how they steer, lean and dip, their paint, lamps, kind, extra and speed; a scooter leans with all it has', () => {
    const fleet = new Fleet([vehicleFile(), vehicleFile()], many, { value: 0 }, false);
    look(fleet, [40, 0.9, 0]);
    const now = { ...moment(), gone: 12, speed: 7, steer: 0.2, lean: 0.1, dip: 0.05, brakes: 1 };
    for (const [kind, extra, lean] of [['sedan', EXTRA.taxi, 0.1], ['scooter', EXTRA.box, 0]] as const) {
      fleet.add(kind, now, 1, new Color(0.5, 0.25, 0.125), extra);
      const { geometry } = fleet.levels[1].group.getObjectByName(`drive-${kind}`) as InstancedMesh;
      const row = (name: string): number[] => Array.from({ length: geometry.getAttribute(name).itemSize }, (_, k) => geometry.getAttribute(name).getComponent(0, k));
      expect(row('drive').map((v) => +v.toFixed(3))).toEqual([12, 0.2, lean, 0.05]);
      expect(row('paint')).toEqual([0.5, 0.25, 0.125, 1]);
      expect(row('which')).toEqual([KINDS.indexOf(kind), extra, 7]);
    }
  });

  it('every change of the shader finds its place in that of three.js', () => {
    const fleet = new Fleet([vehicleFile(), vehicleFile()], many, { value: 0 }, false);
    for (const level of [fleet.finest(vehicleFile()), fleet.levels[1]]) {
      const { vertexShader, fragmentShader } = ShaderLib.lambert;
      const shader = { uniforms: {}, vertexShader, fragmentShader } as unknown as WebGLProgramParametersWithUniforms;
      level.material.onBeforeCompile(shader, null as unknown as WebGLRenderer);
      for (const code of ['attribute vec4 drive', 'vLook = ', 'objectNormal = driven(', 'transformed = ']) expect(shader.vertexShader).toContain(code);
      for (const code of ['varying vec3 vWheel', 'int finish', 'reflectedLight.directDiffuse /', 'totalEmissiveRadiance += shines']) expect(shader.fragmentShader).toContain(code);
      expect(shader.fragmentShader, 'its glow is the lamps').not.toContain('#include <emissivemap_fragment>');
      expect(shader.fragmentShader.includes('held = 0.75')).toBe(level.material.alphaToCoverage);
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
  for (const kind of KINDS) {
    const { low: [, long, wide, sill], high, under } = casterOf(fleet.levels[2].corners(kind), MEASURES[kind]);
    const { size: [length, , top], body: [, narrow] } = MEASURES[kind];
    expect(long, kind).toBeGreaterThan(0.47 * length);
    expect(long, kind).toBeLessThan(0.5 * length + 0.01);
    expect(wide, kind).toBeLessThan(narrow / 2);
    expect(high![3], kind).toBeCloseTo(top - 0.02);
    expect([under > 0.1, sill > under, sill < top], kind).toEqual([true, true, true]);
  }
});
