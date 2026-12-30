import { DoubleSide, Matrix4, Mesh, MeshBasicMaterial, Raycaster, ShaderLib, Vector3, type BufferGeometry, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { WELLS } from '../scene/layout';
import { entranceHouses } from './entranceHouses';
import { bush, foliageMaterial, hedgeLeaves, leafyTree, palm } from './foliage';
import { hedge, PLANT, planter, plantIn, STRIP } from './furniture';
import { leafPixels } from './leafMap';
import { Solid, type P3 } from './solid';
import { LEAVES } from './streetObjects';
import { GUSTS_S } from './wind';

const HEDGES = LEAVES.map(({ hedge }) => hedgeLeaves(STRIP.long, STRIP.high, STRIP.half, hedge));
const PLANTERS = LEAVES.map(({ planter }) => hedgeLeaves(2 * PLANT.long, PLANT.top - PLANT.soil, PLANT.wide, planter, true));
const PLANTS = [
  ['round tree', leafyTree(0, 100, 1.7)],
  ['tree in storeys', leafyTree(1, 100, 1.7)],
  ['palm', palm()],
  ['hedge', HEDGES[0]!],
  ['planter', PLANTERS[0]!],
  ['bush', bush(14, false)],
  ['flowers', bush(14, true)],
] as const;
const corner = (g: BufferGeometry, name: string, i: number): Vector3 => new Vector3().fromBufferAttribute(g.getAttribute(name), i);

const [picture] = leafPixels();
const SIZE = Math.sqrt(picture!.length / 4);
const SEEN = new MeshBasicMaterial({ side: DoubleSide });
const planted = (leaves: BufferGeometry, places: readonly Matrix4[]): Mesh[] =>
  places.map((place) => {
    const plant = new Mesh(leaves, SEEN);
    plant.applyMatrix4(place);
    plant.updateMatrixWorld();
    return plant;
  });
/** Whether a leaf is nearer on that way than so far. */
const leafBefore = (ray: Raycaster, plants: Mesh[], far: number): boolean =>
  ray.intersectObjects(plants).some(({ uv, distance }) => distance < far && picture![(Math.floor(uv!.y * SIZE) * SIZE + Math.floor(uv!.x * SIZE)) * 4 + 3]! >= 128);

/** Of what one sees of something clipped from over there, above its foot: the share that no leaf covers. `way`: from it to the eye. */
function bare(block: Solid, leaves: BufferGeometry, places: readonly Matrix4[], foot: number, way: P3): number {
  const solid = new Mesh(block.geometry(), SEEN);
  const plants = planted(leaves, places);
  const { min, max } = solid.geometry.boundingBox ?? (solid.geometry.computeBoundingBox(), solid.geometry.boundingBox!);
  const to = new Vector3(...way).normalize();
  let [all, open] = [0, 0];
  for (let i = 0; i < 1500; i++) {
    // Evenly through the block, not on a grid that a row of leaves could follow.
    const at = new Vector3(...[0.7549, 0.5698, 0.4302].map((step, k) => min.getComponent(k) + ((i * step) % 1) * (max.getComponent(k) - min.getComponent(k))) as [number, number, number]);
    const ray = new Raycaster(at.addScaledVector(to, 8), to.clone().negate());
    const hit = ray.intersectObject(solid)[0];
    if (!hit || hit.point.y < foot) continue;
    all++;
    if (!leafBefore(ray, plants, hit.distance)) open++;
  }
  expect(all).toBeGreaterThan(100);
  return open / all;
}

/** Where the middle of each spray lies, and how far its leaves reach from there. */
const sprays = (g: BufferGeometry, place: Matrix4): { at: Vector3; reach: number }[] =>
  Array.from({ length: g.getAttribute('position').count / 4 }, (_, card) => {
    const [a, b, c] = [0, 1, 2].map((k) => corner(g, 'position', card * 4 + k).applyMatrix4(place)) as [Vector3, Vector3, Vector3];
    return { at: a.clone().add(c).divideScalar(2), reach: Math.max(a.distanceTo(b), b.distanceTo(c)) / 2 };
  });

describe('plants', () => {
  it.each(PLANTS)('%s: every face has room and a way to the light, and what one program asks for', (_, g) => {
    expect(Object.keys(g.attributes).sort()).toEqual(['bark', 'color', 'loose', 'normal', 'position', 'uv']);
    const { index } = g;
    for (let i = 0; i < index!.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => corner(g, 'position', index!.getX(i + k))) as [Vector3, Vector3, Vector3];
      expect(b.sub(a).cross(c.sub(a)).length()).toBeGreaterThan(1e-5);
    }
    for (let i = 0; i < g.getAttribute('normal').count; i++) expect(corner(g, 'normal', i).length()).toBeCloseTo(1, 3);
  });

  it.each([['round tree', 0, 2], ['tree in storeys', 0, 2], ['palm', 0.005, 4]] as const)('%s: its trunk has the bark of its kind, leaves have none, and as it bends each piece begins in the one below', (name, wood, pieces) => {
    const g = PLANTS.find(([plant]) => plant === name)![1];
    const loose = Array.from(g.getAttribute('loose').array, (v) => +v.toFixed(4));
    expect(new Set(loose.filter((_, i) => corner(g, 'position', i).y < 1.5)), 'near the ground').toEqual(new Set([wood]));
    expect(loose.filter((v) => v !== wood && v !== 0 && v < 0.3), 'neither wood nor a leaf').toEqual([]);
    /** The heights of a ring of eight sides, whose first corner comes twice; of each piece the upper one is the first. */
    const ring = (n: number): number[] => Array.from({ length: 9 }, (_, i) => corner(g, 'position', n * 9 + i).y);
    for (let n = 1; n < pieces; n++) ring(2 * n + 1).forEach((y, i) => expect(y, `piece ${n + 1}, corner ${i}`).toBeLessThan(ring(2 * n - 2)[i]!));
    // The piece after the trunk is the first branch, or the green top of a palm.
    const [first, sides] = [pieces * 18, name === 'palm' ? 6 : 5];
    const bark = g.getAttribute('bark');
    for (let i = first; i <= first + sides; i++) {
      expect(bark.getX(i), 'once round it').toBeCloseTo((i - first) / sides, 5);
      expect(bark.getY(i) - bark.getY(i + sides + 1), 'metres along it').toBeCloseTo(corner(g, 'position', i).distanceTo(corner(g, 'position', i + sides + 1)), 1);
    }
  });

  it.each([['round tree', 0], ['tree in storeys', 1]] as const)('%s: its crown is as wide and as high with few large leaves as with many small ones, and nobody walks into it', (_, kind) => {
    const sizes = ([[190, 1.3], [100, 1.7], [50, 2.1]] as const).map(([count, size]) => {
      const g = leafyTree(kind, count, size);
      const leaves = Array.from({ length: g.getAttribute('position').count }, (_, i) => i).filter((i) => g.getAttribute('loose').getX(i) !== 0).map((i) => corner(g, 'position', i));
      return { wide: Math.max(...leaves.map(({ x, z }) => Math.hypot(x, z))), top: Math.max(...leaves.map(({ y }) => y)), low: Math.min(...leaves.map(({ y }) => y)) };
    });
    for (const { wide, top, low } of sizes) {
      expect(wide).toBeGreaterThan(2.6);
      expect(wide).toBeLessThan(4.6);
      expect(top).toBeGreaterThan(7);
      expect(top).toBeLessThan(9.2);
      expect(low).toBeGreaterThan(2.2);
    }
  });

  it.each([['computer', 0], ['phone', 1]] as const)('nobody sees the box in a hedge or in a planter: leaves cover it, and none grows out of the stone below (%s)', (_, light) => {
    const hedged = new Solid();
    const strips = hedge(hedged, 0, 6, () => -0.5, () => 0.5, 0, STRIP.high);
    for (const way of [[0, 1, 0], [0, 0.2, 1], [0, 0.2, -1], [0.5, 0.5, 1]] as const) expect(bare(hedged, HEDGES[light]!, strips, 0, way), `hedge from ${way}`).toBeLessThan(0.22);
    for (const { at, reach } of strips.flatMap((place) => sprays(HEDGES[light]!, place))) expect(Math.max(Math.abs(at.z) - 0.5, at.y - STRIP.high)).toBeLessThan(0.7 - reach);

    // Lower than a strip of leaves, on a trough 1.15 m high.
    const low = hedge(new Solid(), 0, 3.4, () => -0.5, () => 0.5, 1.15, 0.8);
    for (const { at, reach } of low.flatMap((place) => sprays(HEDGES[light]!, place))) expect(at.y - 0.7 * reach).toBeGreaterThan(1.05);

    for (const n of [1, 2, 3, 4]) {
      const pot = new Solid();
      planter(pot, [0, 0, 0], 2.4, n);
      const place = plantIn([0, 0, 0], n);
      for (const way of [[0, 1, 0], [0, 0.3, 1], [0, 0.3, -1], [1, 0.3, 0], [0.7, 0.4, 0.7]] as const) expect(bare(pot, PLANTERS[light]!, [place], 0.44, way), `planter ${n} from ${way}`).toBeLessThan(0.2);
      for (const { at } of sprays(PLANTERS[light]!, place)) expect(at.y, 'over the rim').toBeGreaterThan(0.42);
    }
    expect(plantIn([0, 0, 0], 1).elements[0] * plantIn([0, 0, 0], 2).elements[0], 'one after the other turned round').toBeLessThan(0);
  });

  it.each([['computer', 0], ['phone', 1]] as const)('who goes down the stairs of an entrance looks at a clean wall: no leaf of the hedge behind it comes through (%s)', (_, light) => {
    const { solid, leaves } = entranceHouses();
    const walls = new Mesh(solid.geometry(), SEEN);
    const plants = planted(HEDGES[light]!, leaves);
    const through: string[] = [];
    for (const [n, { x, z }] of WELLS.entries()) {
      const name = 'ABBCDEF'[n]!;
      if (name === 'B') continue;
      const way = new Vector3('EF'.includes(name) ? -1 : 1, 0, 0);
      for (let i = 0; i < 200; i++) {
        const from = new Vector3((x[0] + x[1]) / 2, 1.2 + 0.7 * ((i * 0.618) % 1), z[0] + ((i + 0.5) / 200) * (z[1] - z[0]));
        const ray = new Raycaster(from, way);
        const wall = ray.intersectObject(walls)[0];
        expect(wall, `${name}: the wall`).toBeDefined();
        if (leafBefore(ray, plants, wall!.distance)) through.push(`${name} ${from.toArray().map((v) => v.toFixed(1)).join(' ')}`);
      }
    }
    expect(through).toEqual([]);
  });

  it('leaves are cut out softly, from both sides in one pass, or half of them would be lit as if they lay the other way round', () => {
    expect(foliageMaterial({ value: 0 })).toMatchObject({ alphaTest: 0.5, alphaToCoverage: true, side: DoubleSide, forceSinglePass: true });
  });

  it('finds the places in the shader of three', () => {
    const wind = { value: 0 };
    const material = foliageMaterial(wind);
    const shader = { uniforms: {}, vertexShader: ShaderLib.lambert.vertexShader, fragmentShader: ShaderLib.lambert.fragmentShader } as WebGLProgramParametersWithUniforms;
    material.onBeforeCompile(shader, {} as WebGLRenderer);
    for (const line of ['attribute float loose;', 'if (loose < 0.0) vColor.rgb = color;', 'float gust = gustAt(foot, wind);']) expect(shader.vertexShader).toContain(line);
    const waves = [...shader.vertexShader.matchAll(/sin\(([\d.]+) \* wind/g)].map(([, speed]) => (Number(speed) * GUSTS_S) / (2 * Math.PI));
    expect(waves).toHaveLength(2);
    for (const often of waves) expect(often, 'whole, or every crown jumps when the gusts begin anew').toBeCloseTo(Math.round(often), 3);
    for (const line of ['clamp((diffuseColor.a - 0.5) / max(fwidth(diffuseColor.a)', 'if (vLoose > 0.01) {', 'bool ringed = vLoose > 0.0025;', 'texture2D(grain, vBark', 'vec3 normal = normalize(normalize(vNormal)', '(dotNL + step(0.01, vLoose)']) expect(shader.fragmentShader).toContain(line);
    expect(shader.uniforms['wind'], 'one wind for all').toBe(wind);
    const turns = [...shader.fragmentShader.matchAll(/(?:vBark \* |cracks\()vec2\(([\d.]+)/g)].map(([, often]) => Number(often));
    expect(turns).toHaveLength(5);
    for (const often of turns) expect(often % 1, 'whole, or a seam runs up every trunk').toBe(0);
    expect(shader.fragmentShader, 'from afar the cracks are their mean').toMatch(/mix\(.+, mean, smoothstep\(/);
  });
});
