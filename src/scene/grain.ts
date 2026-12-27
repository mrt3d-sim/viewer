import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from 'three';
import { mulberry32 } from '../crowd/crowdMath';

const SIZE = 256;
/** Leaves from one side to the other. */
const LEAVES = 44;

/** Soft clouds: four layers, each twice as fine and half as strong. */
function clouds(rand: () => number): Float32Array {
  const out = new Float32Array(SIZE * SIZE);
  for (const cells of [4, 8, 16, 32]) {
    const spots = Float32Array.from({ length: cells * cells }, () => rand() / cells);
    const step = SIZE / cells;
    const spot = (x: number, y: number): number => spots[(y % cells) * cells + (x % cells)]!;
    for (let i = 0; i < out.length; i++) {
      const [x, y] = [(i % SIZE) / step, Math.floor(i / SIZE) / step];
      const [a, b] = [Math.floor(x), Math.floor(y)];
      const [u, v] = [x - a, y - b].map((t) => t * t * (3 - 2 * t)) as [number, number];
      out[i]! += (spot(a, b) * (1 - u) + spot(a + 1, b) * u) * (1 - v) + (spot(a, b + 1) * (1 - u) + spot(a + 1, b + 1) * u) * v;
    }
  }
  return out;
}

/** Leaves over one another: each has its own shade and is darker towards its edge. */
function leaves(rand: () => number): Float32Array {
  const spots = Float32Array.from({ length: LEAVES * LEAVES * 3 }, rand);
  const step = SIZE / LEAVES;
  return Float32Array.from({ length: SIZE * SIZE }, (_, i) => {
    const [x, y] = [(i % SIZE) / step, Math.floor(i / SIZE) / step];
    let near = Infinity;
    let shade = 0;
    for (let b = Math.floor(y) - 1; b < y + 1; b++) {
      for (let a = Math.floor(x) - 1; a < x + 1; a++) {
        const n = 3 * (((b + LEAVES) % LEAVES) * LEAVES + ((a + LEAVES) % LEAVES));
        const d = (a + spots[n]! - x) ** 2 + (b + spots[n + 1]! - y) ** 2;
        if (d < near) [near, shade] = [d, spots[n + 2]!];
      }
    }
    return shade - 0.6 * near;
  });
}

/**
 * The one noise of all surfaces, which repeats: fine grain in red, soft clouds in green, leaves in blue. Each goes round one half, and that
 * is what its smaller pictures come to: from afar a surface has its own colour again, before its pattern is finer than a pixel and flickers.
 */
export function grainPixels(): Uint8Array {
  const rand = mulberry32(11);
  const data = new Uint8Array(SIZE * SIZE * 4).fill(255);
  [Float32Array.from({ length: SIZE * SIZE }, rand), clouds(rand), leaves(rand)].forEach((layer, channel) => {
    const middle = layer.reduce((sum, v) => sum + v, 0) / layer.length;
    const most = layer.reduce((max, v) => Math.max(max, Math.abs(v - middle)), 0);
    layer.forEach((v, i) => (data[i * 4 + channel] = Math.round(127.5 * (1 + (v - middle) / most))));
  });
  return data;
}

let map: DataTexture | null = null;

/** Made once and kept: the street and the platform read the same one. */
export function grainMap(): DataTexture {
  if (map) return map;
  map = new DataTexture(grainPixels(), SIZE, SIZE);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}
