import { ShaderLib, Vector3, type BufferGeometry, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { bush, foliageMaterial, hedgeLeaves, leafyTree, palm } from './foliage';
import { STRIP } from './furniture';

const PLANTS = [
  ['round tree', leafyTree(0, 100, 1.7)],
  ['tree in storeys', leafyTree(1, 100, 1.7)],
  ['palm', palm()],
  ['hedge', hedgeLeaves(STRIP.long, STRIP.high, STRIP.half, [60, 0.62])],
  ['planter', hedgeLeaves(2.1, 0.32, 0.17, [36, 0.4], true)],
  ['bush', bush(14, false)],
  ['flowers', bush(14, true)],
] as const;
const corner = (g: BufferGeometry, name: string, i: number): Vector3 => new Vector3().fromBufferAttribute(g.getAttribute(name), i);

describe('plants', () => {
  it.each(PLANTS)('%s: every face has room and a way to the light, and what one program asks for', (_, g) => {
    expect(Object.keys(g.attributes).sort()).toEqual(['color', 'loose', 'normal', 'position', 'uv']);
    const { index } = g;
    for (let i = 0; i < index!.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => corner(g, 'position', index!.getX(i + k))) as [Vector3, Vector3, Vector3];
      expect(b.sub(a).cross(c.sub(a)).length()).toBeGreaterThan(1e-5);
    }
    for (let i = 0; i < g.getAttribute('normal').count; i++) expect(corner(g, 'normal', i).length()).toBeCloseTo(1, 3);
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

  it('nobody sees the block under a hedge: leaves lie everywhere on its top and its sides, none far out of it', () => {
    const { long, high, half } = STRIP;
    const g = hedgeLeaves(long, high, half, [60, 0.62]);
    const middles = Array.from({ length: g.getAttribute('position').count / 4 }, (_, card) => [0, 1, 2, 3].reduce((sum, k) => sum.add(corner(g, 'position', card * 4 + k)), new Vector3()).divideScalar(4));
    const bare: string[] = [];
    for (let x = -long / 2 + 0.1; x < long / 2 - 0.05; x += 0.1) {
      for (let t = 0.05; t < 1; t += 0.05) for (const p of [new Vector3(x, 0, (2 * t - 1) * half), new Vector3(x, -t * high, half), new Vector3(x, -t * high, -half)]) if (!middles.some((m) => m.distanceTo(p) < 0.3)) bare.push(p.toArray().map((v) => v.toFixed(2)).join(' '));
    }
    expect(bare).toEqual([]);
    for (let i = 0; i < g.getAttribute('position').count; i++) {
      const { y, z } = corner(g, 'position', i);
      expect(Math.max(Math.abs(z) - half, y)).toBeLessThan(0.45);
    }
  });

  it('finds the places in the shader of three', () => {
    const wind = { value: 0 };
    const material = foliageMaterial(wind);
    const shader = { uniforms: {}, vertexShader: ShaderLib.lambert.vertexShader, fragmentShader: ShaderLib.lambert.fragmentShader } as WebGLProgramParametersWithUniforms;
    material.onBeforeCompile(shader, {} as WebGLRenderer);
    for (const line of ['attribute float loose;', 'if (loose < 0.0) vColor.rgb = color;', 'float gust = gustAt(foot, wind);']) expect(shader.vertexShader).toContain(line);
    for (const line of ['if (vLoose > 0.01) {', 'texture2D(grain', 'vec3 normal = normalize(normalize(vNormal)', '(dotNL + step(0.01, vLoose)']) expect(shader.fragmentShader).toContain(line);
    expect(shader.uniforms['wind'], 'one wind for all').toBe(wind);
  });
});
