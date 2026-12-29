import { describe, expect, it } from 'vitest';
import { SRGBColorSpace } from 'three';
import { LEAF_PARTS, leafMap, leafPixels } from './leafMap';

const levels = leafPixels();
const sizeOf = (level: Uint8Array): number => Math.sqrt(level.length / 4);
const alpha = (level: Uint8Array, x: number, y: number): number => level[(y * sizeOf(level) + x) * 4 + 3]!;
const colour = (level: Uint8Array, x: number, y: number): number[] => [0, 1, 2].map((k) => level[(y * sizeOf(level) + x) * 4 + k]!);

describe('the picture of the leaves', () => {
  it.each(Object.entries(LEAF_PARTS))('%s: as much of every smaller picture is leaf as of the first, so no crown gets thin far off', (_, [u, v]) => {
    const share = (level: Uint8Array): number => {
      const half = sizeOf(level) / 2;
      let leaf = 0;
      for (let y = 0; y < half; y++) for (let x = 0; x < half; x++) if (alpha(level, u * 2 * half + x, v * 2 * half + y) >= 128) leaf++;
      return leaf / half ** 2;
    };
    const first = share(levels[0]!);
    expect(first).toBeGreaterThan(0.25);
    expect(first).toBeLessThan(0.8);
    for (const level of levels.slice(1).filter((l) => sizeOf(l) >= 16)) expect(Math.abs(share(level) - first), `${sizeOf(level)} pixels`).toBeLessThan(0.05);
  });

  it('beside a leaf lies the colour of leaves and nothing pale or black, or each would have an edge of it', () => {
    for (const level of levels.slice(0, 5)) {
      const size = sizeOf(level);
      let worst = 0;
      for (let y = 1; y < size - 1; y++) {
        for (let x = 1; x < size - 1; x++) {
          if (alpha(level, x, y) > 0) continue;
          const leaves = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([a, b]) => alpha(level, x + a!, y + b!) >= 128).map(([a, b]) => colour(level, x + a!, y + b!));
          if (!leaves.length) continue;
          const [light, dark] = [Math.max(...leaves.flat()), Math.min(...leaves.flat())];
          for (const c of colour(level, x, y)) worst = Math.max(worst, c - light, dark - c);
        }
      }
      expect(worst, `${size} pixels, of 255`).toBeLessThan(75);
    }
  });

  it('is there with all its smaller pictures before a street is drawn', async () => {
    const { texture, drawn } = leafMap();
    await drawn;
    expect(texture.mipmaps!.map(({ width }) => width)).toEqual(levels.map(sizeOf));
    expect(texture.colorSpace).toBe(SRGBColorSpace);
  });

  it('no part reaches into its neighbour, and what is wood lies on a leaf, or a trunk would throw no shadow', () => {
    const size = sizeOf(levels[0]!);
    for (let i = 0; i < size; i++) for (const edge of [0, size / 2 - 1, size / 2, size - 1]) expect([alpha(levels[0]!, i, edge), alpha(levels[0]!, edge, i)]).toEqual([0, 0]);
    const [u, v] = LEAF_PARTS.tree;
    for (const x of [-1, 0]) for (const y of [-1, 0]) expect(alpha(levels[0]!, (u + 0.25) * size + x, (v + 0.25) * size + y)).toBe(255);
  });
});
