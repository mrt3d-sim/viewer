import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from 'three';
import { mulberry32 } from '../crowd/mulberry32';

const SIZE = 256;
/** Leaves from one side to the other. */
const LEAVES = 44;

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Soft clouds: four layers, each twice as fine and half as strong. */
function clouds(rand: () => number): Float32Array {
  const out = new Float32Array(SIZE * SIZE);
  for (const cells of [4, 8, 16, 32]) {
    const spots = new Float32Array(cells * cells).map(() => rand() / cells);
    const step = SIZE / cells;
    for (let i = 0; i < out.length; i++) {
      const x = (i % SIZE) / step;
      const y = Math.floor(i / SIZE) / step;
      const a = Math.floor(x);
      const b = Math.floor(y);
      const u = smooth(x - a);
      const v = smooth(y - b);
      const right = (a + 1) % cells;
      const row = b * cells;
      const below = ((b + 1) % cells) * cells;
      out[i]! += (spots[row + a]! * (1 - u) + spots[row + right]! * u) * (1 - v) + (spots[below + a]! * (1 - u) + spots[below + right]! * u) * v;
    }
  }
  return out;
}

/** Leaves over one another: each has its own shade and is darker towards its edge. */
function leaves(rand: () => number): Float32Array {
  const out = new Float32Array(SIZE * SIZE);
  const spots = new Float32Array(LEAVES * LEAVES * 3).map(rand);
  const step = SIZE / LEAVES;
  for (let i = 0; i < out.length; i++) {
    const x = (i % SIZE) / step;
    const y = Math.floor(i / SIZE) / step;
    let near = Infinity;
    let shade = 0;
    for (let b = Math.floor(y) - 1; b < y + 1; b++) {
      for (let a = Math.floor(x) - 1; a < x + 1; a++) {
        const n = 3 * (((b + LEAVES) % LEAVES) * LEAVES + ((a + LEAVES) % LEAVES));
        const d = (a + spots[n]! - x) ** 2 + (b + spots[n + 1]! - y) ** 2;
        if (d < near) {
          near = d;
          shade = spots[n + 2]!;
        }
      }
    }
    out[i] = shade - 0.6 * near;
  }
  return out;
}

/**
 * The one noise of all surfaces, which repeats: fine grain in red, soft clouds in green, leaves in blue. Each goes round one half, and that
 * is what its smaller pictures come to: from afar a surface has its own colour again, before its pattern is finer than a pixel and flickers.
 */
export function grainPixels(): Uint8Array {
  const rand = mulberry32(11);
  const data = new Uint8Array(SIZE * SIZE * 4).fill(255);
  [new Float32Array(SIZE * SIZE).map(rand), clouds(rand), leaves(rand)].forEach((layer, channel) => {
    let sum = 0;
    for (const v of layer) sum += v;
    const middle = sum / layer.length;
    let most = 0;
    for (const v of layer) most = Math.max(most, Math.abs(v - middle));
    for (let i = 0; i < layer.length; i++) data[i * 4 + channel] = Math.round(127.5 * (1 + (layer[i]! - middle) / most));
  });
  return data;
}

let map: DataTexture | null = null;

/**
 * Slabs and tiles, the same in the street and in the station. A `cell` is one of them: each is up to half of `shade` lighter or darker, with dark
 * joints. A joint that is finer than a pixel gets weaker instead, and so does the shade of slabs that get too small.
 */
export const SLABS = /* glsl */ `
  float anyOf(vec2 cell) {
    return fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  }
  /** 0 … 1: from where one is too small to be told from the next. */
  float slabSeen(vec2 wide) {
    return clamp(1.4 - 2.8 * max(wide.x, wide.y), 0.0, 1.0);
  }
  float laid(vec2 cell, vec2 wide, vec2 halfJoint, float shade, float dark) {
    vec2 off = 0.5 - abs(fract(cell) - 0.5);
    vec2 joint = clamp((min(off + 0.5 * wide, halfJoint) - max(off - 0.5 * wide, -halfJoint)) / wide, 0.0, 1.0);
    // Within a pixel of its edge a slab has the shade of the next one too.
    float seen = slabSeen(wide) * clamp(off.x / wide.x, 0.0, 1.0) * clamp(off.y / wide.y, 0.0, 1.0);
    return (1.0 + shade * anyOf(floor(cell)) * seen) * (1.0 - dark * max(joint.x, joint.y));
  }`;

/**
 * Made once and kept: the street and the platform read the same one. A worker makes its pixels, or the first picture would wait for them;
 * until they come it is one half everywhere, which is no pattern. If the worker cannot start, the page makes them itself.
 */
export function grainMap(): DataTexture {
  if (map) return map;
  const texture = new DataTexture(null, SIZE, SIZE);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  const fill = (pixels: Uint8Array): void => {
    texture.image.data = pixels;
    texture.needsUpdate = true;
  };
  fill(new Uint8Array(SIZE * SIZE * 4).fill(128));
  // The unit tests have no workers.
  if (typeof Worker === 'undefined') fill(grainPixels());
  else {
    const worker = new Worker(new URL('./grain.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<Uint8Array>) => fill(e.data);
    worker.onerror = () => fill(grainPixels());
  }
  return (map = texture);
}
