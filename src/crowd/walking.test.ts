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
  /** Which way he looks, as long as he is large; and how far he leans to the front. */
  dx: number;
  dz: number;
  leans: number;
  walks: number;
  there: number;
}
const seen = ({ group }: Walkers): Seen[] =>
  (group.children as InstancedMesh[])
    .filter(({ name, visible }) => name.startsWith('walking-') && visible)
    .flatMap((mesh) =>
      Array.from({ length: mesh.count }, (_, i) => {
        const at = new Matrix4().fromArray(mesh.instanceMatrix.array, i * 16).elements;
        const [x, y, z] = at.slice(12) as V3;
        const [own, body] = ['own', 'body'].map((name) => mesh.geometry.getAttribute(name) as InterleavedBufferAttribute) as [InterleavedBufferAttribute, InterleavedBufferAttribute];
        return { x, y, z, dx: at[8]!, dz: at[10]!, leans: body.getX(i), walks: own.getX(i), there: own.getZ(i) };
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
    expect(both.filter(({ there }) => there < 1).length, 'only who has just set out, or is about to go').toBeLessThan(6);
    expect((made.group.children as InstancedMesh[]).find(({ name }) => name === 'walkers-shades')!.count, 'each has a shade').toBe(both.length);
    setShellView('platform');
    made.move(5000, RUSH, false, NONE, ALL, 1);
    expect(seen(made)).toEqual([]);
  });

  it('look the way they go, in their full width, and lean to the front only on the way up a stair', () => {
    const large = [0.96, 1, 1.04];
    let turns = 0;
    const [up, down]: [number[], number[]] = [[], []];
    for (let t = 5000; t < 5024; t += 0.5) {
      made.move(t, RUSH, false, NONE, ALL, 1);
      const before = seen(made);
      made.move(t + 0.1, RUSH, false, NONE, ALL, 1);
      const after = seen(made);
      for (const { x, y, z, dx, dz, leans, walks } of before) {
        const tall = Math.hypot(dx, dz);
        expect(Math.min(...large.map((one) => Math.abs(one - tall))), `${x} ${y} ${z}`).toBeLessThan(1e-4);
        const next = after.find((one) => Math.hypot(one.x - x, one.z - z) < 0.2 && Math.abs(one.y - y) < 0.3);
        if (!next || Math.hypot(next.x - x, next.z - z) < 0.03) continue;
        turns++;
        expect((next.x - x) * dx + (next.z - z) * dz, `${x} ${y} ${z}`).toBeGreaterThan(0);
        // On a stair, in the middle of it; on an escalator one stands.
        if (walks < 1 || Math.abs(next.y - y) < 0.03 || y > STREET_Y - 1.5) continue;
        (next.y > y ? up : down).push(leans);
      }
    }
    expect(turns).toBeGreaterThan(2000);
    const middle = (list: number[]): number => list.sort((a, b) => a - b)[list.length >> 1]!;
    expect(middle(up)).toBeGreaterThan(0.1);
    expect(middle(down)).toBeLessThan(0.02);
  });

  it('come and go in a second, also where one looks down the stairs from the hall', () => {
    const near = lookFrom([-17.3, 9.7, 0.6], [-25, 5, 0.6]);
    const heads: Seen[] = [];
    for (let t = 5000; t < 5024; t += 0.1) {
      const before = seen(made);
      made.move(t, RUSH, false, NONE, near, 1);
      const now = seen(made);
      heads.push(...now);
      const fresh = now.filter(({ x, y, z }) => y < 7.5 && !before.some((one) => Math.hypot(one.x - x, one.y - y, one.z - z) < 0.3));
      if (t > 5000) for (const { there } of fresh) expect(there).toBeLessThan(0.2);
    }
    expect(heads.filter(({ y }) => y < 7).length).toBeGreaterThan(20);
    expect(heads.some(({ there }) => there === 1)).toBe(true);
  });

  it('come in softly, fade between the floors where one sees them all, and nobody walks through the camera', () => {
    made.move(5000, RUSH, false, NONE, ALL, 0.25);
    expect(seen(made).every(({ there }) => there <= 0.25)).toBe(true);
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
    const [open, shut] = [new Set<string>(), new Set<string>()];
    for (let t = 5000; t < 5024; t += 0.5) {
      made.move(t, RUSH, false, NONE, ALL, 1);
      const inLanes = seen(made).filter(({ x, y, z }) => Math.abs(y - CONCOURSE_Y) < 0.1 && Math.abs(z) < 7 && (Math.abs(x + 34.8) < 0.45 || Math.abs(x - 27.2) < 0.45));
      expect([...openLanes.values()].filter((share) => share === 1).length).toBeGreaterThanOrEqual(inLanes.length);
      for (const [name, share] of openLanes) if (share === 1) open.add(name);
      for (const name of open) if (!openLanes.has(name)) shut.add(name);
    }
    expect(open.size).toBe(11);
    expect(shut.size, 'and it shuts again').toBeGreaterThan(8);
  });

  it('get their finest bodies later, and nobody is gone meanwhile', () => {
    const near = lookFrom([-60, 9.6, -5], [-40, 9, -5]);
    made.move(5000, RUSH, false, NONE, near, 1);
    const before = seen(made).length;
    expect(before, 'whoever stands in the hall sees them').toBeGreaterThan(5);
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
