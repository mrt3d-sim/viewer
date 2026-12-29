import { BoxGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera, ShaderLib, Uint8BufferAttribute, Vector3, type InstancedMesh, type InterleavedBufferAttribute, type Material, type Object3D, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { afterEach, describe, expect, it } from 'vitest';
import { CROWD_IDS, type CrowdId } from '../assets/manifest';
import type { FacilityId } from '../contracts/types';
import { setOutdoors, setShellView } from '../scene/cutaway';
import { openLanes } from '../scene/gateLanes';
import { roadOver } from '../scene/Ground';
import { CONCOURSE_Y, facilityRect, inRect, STREET_Y } from '../scene/layout';
import type { RoadNow } from '../world/carFree';
import { PARTS } from './living';
import { walkers, type Walkers } from './walking';

type V3 = [number, number, number];
/** Part of the body, its joints as in the files, and its box: middle and size. */
const BODY: readonly [number, V3, V3, V3][] = [
  [0, [80, 140, 90], [0, 1.2, 0], [0.4, 0.8, 0.2]],
  [1, [86, 46, 90], [0.09, 0.64, 0], [0.12, 0.4, 0.12]],
  [3, [133, 107, 90], [0.24, 1.2, 0], [0.08, 0.26, 0.08]],
];
function figure(parts = true): Object3D {
  const boxes = BODY.map(([part, joints, middle, size]) => {
    const box = new BoxGeometry(...size).translate(...middle);
    if (parts) box.setAttribute(PARTS, new Uint8BufferAttribute(Array.from({ length: 24 }, () => [part, ...joints]).flat(), 4));
    return box;
  });
  return new Group().add(new Mesh(mergeGeometries(boxes), new MeshStandardMaterial()));
}
const figures = (parts = true): Record<CrowdId, Object3D[]> => Object.fromEntries(CROWD_IDS.map((id) => [id, [figure(parts), figure(parts), figure(parts)]])) as Record<CrowdId, Object3D[]>;

const now = async (): Promise<void> => {};
const RUSH: RoadNow = { closed: false, minute: 8 * 60, fast: false, jump: false };
const NONE: ReadonlySet<FacilityId> = new Set();
const lookFrom = (eye: V3, at: V3): PerspectiveCamera => {
  const camera = new PerspectiveCamera(50, 1.6, 0.1, 2000);
  camera.position.set(...eye);
  camera.lookAt(new Vector3(...at));
  return camera;
};
/** Over all of the station, from far off. */
const ALL = lookFrom([-100, 900, 1], [-100, 0, 0]);
interface Seen {
  x: number;
  y: number;
  z: number;
  walks: number;
  there: number;
}
const seen = ({ group }: Walkers): Seen[] =>
  (group.children as InstancedMesh[])
    .filter(({ name, visible }) => name.startsWith('walking-') && visible)
    .flatMap((mesh) =>
      Array.from({ length: mesh.count }, (_, i) => {
        const [x, y, z] = new Matrix4().fromArray(mesh.instanceMatrix.array, i * 16).elements.slice(12) as V3;
        const own = mesh.geometry.getAttribute('own') as InterleavedBufferAttribute;
        return { x, y, z, walks: own.getX(i), there: own.getZ(i) };
      }),
    );

describe('those who walk', async () => {
  const made = (await walkers(figures(), false, now))!;
  afterEach(() => {
    setShellView('solid');
    setOutdoors(false);
    roadOver.value = false;
  });

  it('nobody does while the files have no parts of the body', async () => {
    expect(await walkers(figures(false), false, now)).toBeNull();
  });

  it('are in the hall and on its stairs, and on the pavements once the streets are drawn', () => {
    made.move(5000, RUSH, false, NONE, ALL, 1);
    const inside = seen(made);
    expect(inside.length).toBeGreaterThan(50);
    expect(inside.every(({ y }) => y < STREET_Y - 0.9)).toBe(true);
    setOutdoors(true);
    setShellView('street');
    roadOver.value = true;
    made.move(5000, RUSH, false, NONE, ALL, 1);
    const both = seen(made);
    expect(both.length).toBeGreaterThan(inside.length + 80);
    expect(both.every(({ there }) => there === 1)).toBe(true);
    setShellView('platform');
    made.move(5000, RUSH, false, NONE, ALL, 1);
    expect(seen(made)).toEqual([]);
  });

  it('come in softly, fade between the floors where one sees them all, and nobody walks through the camera', () => {
    made.move(5000, RUSH, false, NONE, ALL, 0.25);
    expect(seen(made).every(({ there }) => there === 0.25)).toBe(true);
    setShellView('all');
    const over = Array.from({ length: 24 }, (_, t) => {
      made.move(5000 + t, RUSH, false, NONE, ALL, 1);
      return seen(made);
    }).flat();
    const [deep, onFloor] = [over.filter(({ y }) => y < 6.4), over.filter(({ y }) => Math.abs(y - CONCOURSE_Y) < 0.1)];
    expect(deep.length).toBeGreaterThan(5);
    expect(deep.every(({ there }) => there < 1)).toBe(true);
    expect(onFloor.every(({ there }) => there === 1)).toBe(true);
    setShellView('solid');
    made.move(5000, RUSH, false, NONE, ALL, 1);
    const { x, y, z } = seen(made).find((one) => Math.abs(one.y - CONCOURSE_Y) < 0.1)!;
    made.move(5000, RUSH, false, NONE, lookFrom([x, y + 1.6, z + 0.2], [x + 1, y + 1.6, z + 0.2]), 1);
    expect(seen(made).filter((one) => Math.hypot(one.x - x, one.z - z) < 0.1)).toEqual([]);
  });

  it('are gone before a flat cut slices them, and from the platform nobody sees them end on its stairs', () => {
    const [heights, cut]: number[][] = [[], []];
    for (let t = 5000; t < 5024; t++) {
      setShellView('concourse');
      made.move(t, RUSH, false, NONE, ALL, 1);
      cut!.push(...seen(made).map(({ y }) => y));
      setShellView('solid');
      made.move(t, RUSH, false, NONE, ALL, 1);
      heights!.push(...seen(made).map(({ y }) => y));
      made.move(t, RUSH, false, NONE, lookFrom([-17.3, 1.7, 1.7], [-14.46, 1.63, -0.16]), 1);
      expect(seen(made)).toEqual([]);
    }
    expect(Math.max(...heights!)).toBeGreaterThan(16);
    expect(Math.max(...cut!)).toBeGreaterThan(8.5);
    // The cut lies at 11.15 m, and he is 1.9 m tall.
    expect(Math.max(...cut!)).toBeLessThan(9.26);
  });

  it('stand on an escalator while it runs, and climb it once it has stopped', () => {
    const steep = facilityRect('ESC-C1');
    const riding = (): Seen[] => seen(made).filter(({ x, y, z }) => inRect(steep, x, z) && y > 9 && y < 17);
    made.move(5000, RUSH, false, NONE, ALL, 1);
    expect(riding().length).toBeGreaterThan(0);
    expect(riding().every(({ walks }) => walks === 0)).toBe(true);
    const out = new Set<FacilityId>(['ESC-C1']);
    for (const t of [5000.1, 5000.3, 5000.5]) made.move(t, RUSH, false, out, ALL, 1);
    expect(riding().every(({ walks }) => walks === 1)).toBe(true);
  });

  it('open the gate they walk through, and only that one', () => {
    const open = new Set<string>();
    for (let t = 5000; t < 5024; t += 0.5) {
      made.move(t, RUSH, false, NONE, ALL, 1);
      const inLanes = seen(made).filter(({ x, y, z }) => Math.abs(y - CONCOURSE_Y) < 0.1 && Math.abs(z) < 7 && (Math.abs(x + 34.8) < 0.45 || Math.abs(x - 27.2) < 0.45));
      expect([...openLanes.values()].filter((share) => share === 1).length).toBeGreaterThanOrEqual(inLanes.length);
      for (const [name, share] of openLanes) if (share === 1) open.add(name);
    }
    expect(open.size).toBe(11);
  });

  it('get their finest bodies later, and nobody is gone meanwhile', () => {
    const near = lookFrom([-60, 9.6, -5], [-40, 9, -5]);
    made.move(5000, RUSH, false, NONE, near, 1);
    const before = seen(made).length;
    const drawn = made.group.children.length;
    made.refine(figures());
    made.move(5000, RUSH, false, NONE, near, 1);
    expect(seen(made)).toHaveLength(before);
    expect(made.group.children.length).toBeGreaterThan(drawn);
  });

  it('are bent by the shader, which changes softly to those who stand, and tints their shirts', () => {
    const { material } = (made.group.children as InstancedMesh[]).find(({ name }) => name === 'walking-crowd-office')!;
    const { vertexShader, fragmentShader } = ShaderLib.standard;
    const shader = { uniforms: {}, vertexShader, fragmentShader } as unknown as WebGLProgramParametersWithUniforms;
    (material as Material).onBeforeCompile(shader, null as unknown as WebGLRenderer);
    for (const code of ['vec3 living(', 'vec3 bent(', 'objectNormal = normalize(mix(', 'transformed = mix(']) expect(shader.vertexShader).toContain(code);
    for (const code of ['discard;', 'vec3 BROWN', 'vTint.rgb, vArm']) expect(shader.fragmentShader).toContain(code);
    // Declared twice it would not compile.
    for (const name of ['attribute vec4 _part;', 'attribute vec4 legs;', 'uniform vec3 look;']) expect(shader.vertexShader.split(name)).toHaveLength(2);
  });
});
