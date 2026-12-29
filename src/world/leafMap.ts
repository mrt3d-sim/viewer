import { DataTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three';
import { mulberry32 } from '../crowd/mulberry32';

/**
 * One picture with four parts, each cut out of the plants by its alpha: a spray of leaves of a street tree, the leaflets of a palm frond from its stem (v 0) to its tip, small leaves of a hedge, and
 * blossoms. Red, green and blue are how light a leaf is; the plants give it its colour.
 */
export const LEAF_PARTS = { tree: [0, 0], palm: [0.5, 0], hedge: [0, 0.5], blossom: [0.5, 0.5] } as const;
export type LeafPart = keyof typeof LEAF_PARTS;
/** Of the whole picture, and of a part. */
const SIZE = 512;
const HALF = SIZE / 2;
/** A leaf ends so far before the edge of its part, or its neighbour would show there in the smaller pictures. */
const RIM = 6;

/** Red, green, blue and alpha from 0 to 1 for each pixel. */
type Pixels = Float32Array;

function draw(): Pixels {
  const rand = mulberry32(29);
  const out = new Float32Array(SIZE * SIZE * 4);
  /** What lies in a part at a pixel of it; `tone`: red, green, blue. */
  const dot = ([u, v]: readonly [number, number], x: number, y: number, tone: readonly [number, number, number]): void => {
    if (x < RIM || y < RIM || x >= HALF - RIM || y >= HALF - RIM) return;
    out.set([...tone, 1], ((v * SIZE + y) * SIZE + u * SIZE + x) * 4);
  };
  /** From its stem outwards, so many pixels long and wide (half): one side lighter than the other, with a pale rib between them. */
  const leaf = (part: readonly [number, number], cx: number, cy: number, angle: number, long: number, wide: number, light: number, tint = 0): void => {
    const [ux, uy] = [Math.cos(angle), Math.sin(angle)];
    for (let y = Math.floor(cy - long); y <= cy + long; y++) {
      for (let x = Math.floor(cx - long); x <= cx + long; x++) {
        const along = ((x - cx) * ux + (y - cy) * uy) / long;
        const across = ((y - cy) * ux - (x - cx) * uy) / wide;
        if (along < 0 || along > 1 || Math.abs(across) > Math.sin(Math.PI * along ** 0.8) ** 0.85) continue;
        const k = light * (Math.abs(across) < 0.14 ? 1.14 : 0.93 + 0.09 * Math.sign(across)) * (0.86 + 0.2 * along);
        dot(part, x, y, [(0.8 + tint) * k, 0.86 * k, (0.66 - tint) * k]);
      }
    }
  };
  const twig = (part: readonly [number, number], angle: number, long: number): void => {
    for (let s = 0; s < long; s++) for (const d of [0, 1]) dot(part, Math.round(HALF / 2 + Math.cos(angle) * s) + d, Math.round(HALF / 2 + Math.sin(angle) * s), [0.36, 0.33, 0.26]);
  };

  const { tree, palm, hedge, blossom } = LEAF_PARTS;
  for (let n = 0; n < 9; n++) twig(tree, n * 0.7 + rand() * 0.4, HALF * (0.28 + 0.12 * rand()));
  // From the outside inwards: the inner ones lie on top and are lighter.
  for (let n = 0; n < 300; n++) {
    const a = n * 2.39996 + rand() * 0.9;
    const r = HALF * 0.86 * (0.03 + 0.5 * Math.sqrt(1 - n / 300) * (0.62 + 0.42 * rand()));
    leaf(tree, HALF / 2 + Math.cos(a) * r, HALF / 2 + Math.sin(a) * r, a + (rand() - 0.5) * 1.7, HALF * (0.06 + rand() * 0.032), HALF * (0.017 + rand() * 0.008), 0.55 + 0.5 * rand(), 0.12 * (rand() - 0.3));
  }
  for (let n = 0; n < 420; n++) {
    const a = rand() * 2 * Math.PI;
    const r = HALF * 0.45 * Math.sqrt(1 - n / 420) * (0.7 + 0.3 * rand());
    leaf(hedge, HALF / 2 + Math.cos(a) * r, HALF / 2 + Math.sin(a) * r, rand() * 2 * Math.PI, HALF * (0.052 + rand() * 0.024), HALF * (0.019 + rand() * 0.008), 0.5 + 0.55 * rand(), 0.1 * (rand() - 0.4));
  }
  for (let y = RIM; y < HALF - RIM; y++) {
    const v = y / HALF;
    const wide = 0.95 * Math.min(1, v * 7) ** 0.6 * (1 - v ** 3.2);
    for (let x = 0; x < HALF; x++) {
      const u = Math.abs((x + 0.5) / (HALF / 2) - 1);
      const lane = v * 30 - u * 5.5;
      const which = Math.floor(lane);
      const rib = u < 0.03;
      if (!rib && (u > wide * (0.86 + 0.14 * Math.sin(which * 12.9)) || lane - which > 0.62 * (1 - 0.55 * u))) continue;
      const k = (0.72 + 0.34 * Math.abs(Math.sin(which * 7.7))) * (rib ? 0.9 : 1);
      dot(palm, x, y, [0.78 * k, 0.84 * k, 0.63 * k]);
    }
  }
  for (let n = 0; n < 26; n++) {
    const [a, r] = [n * 2.39996, HALF * 0.4 * Math.sqrt(1 - n / 26)];
    const [x, y, turn, long, light] = [HALF / 2 + Math.cos(a) * r, HALF / 2 + Math.sin(a) * r, rand() * 6.28, HALF * (0.075 + 0.03 * rand()), 0.8 + 0.3 * rand()];
    for (let p = 0; p < 5; p++) leaf(blossom, x, y, turn + p * 1.2566, long, long * 0.42, light, 0.08);
    for (let i = 0; i < 40; i++) dot(blossom, Math.round(x + 3.4 * Math.cos(i)), Math.round(y + (i % 4) * Math.sin(i)), [0.95, 0.78, 0.3]);
  }
  return out;
}

/** Half as large: a leaf keeps its colour, whatever lies beside it. */
function halved(from: Pixels, size: number): Pixels {
  const next = size / 2;
  const out = new Float32Array(next * next * 4);
  for (let i = 0; i < next * next; i++) {
    const first = Math.floor(i / next) * 2 * size + (i % next) * 2;
    let alpha = 0;
    for (let n = 0; n < 4; n++) {
      const at = first + (n & 1) + (n >> 1) * size;
      const a = from[at * 4 + 3]!;
      for (let k = 0; k < 3; k++) out[i * 4 + k]! += from[at * 4 + k]! * a;
      alpha += a;
    }
    for (let k = 0; k < 3; k++) out[i * 4 + k]! /= alpha || 1;
    out[i * 4 + 3] = alpha / 4;
  }
  return out;
}

/** How much of each part is leaf, or the number its alphas have to be multiplied by for so much of it to be leaf. */
function shares(level: Pixels, size: number, wanted?: readonly number[]): number[] {
  return Object.values(LEAF_PARTS).map(([u, v], part) => {
    const alphas = new Float32Array((size / 2) ** 2);
    for (let i = 0; i < alphas.length; i++) alphas[i] = level[((v * size + Math.floor((2 * i) / size)) * size + u * size + (i % (size / 2))) * 4 + 3]!;
    if (!wanted) return alphas.filter((a) => a > 0.5).length / alphas.length;
    const last = alphas.sort()[Math.max(0, alphas.length - 1 - Math.floor(wanted[part]! * alphas.length))]!;
    return last > 0 ? 0.5 / last : 1;
  });
}

/**
 * The picture and all smaller ones, one after the other. In each of them as much is leaf as in the first, or a tree would lose its leaves with the distance; and where there is none lies the colour of the
 * leaves near by, or each would have a pale edge.
 */
export function leafPixels(): Uint8Array<ArrayBuffer>[] {
  const levels = [draw()];
  for (let size = SIZE; size > 2; size /= 2) levels.push(halved(levels.at(-1)!, size));
  const wanted = shares(levels[0]!, SIZE);
  for (let n = levels.length - 2; n >= 0; n--) {
    const [level, coarser, size] = [levels[n]!, levels[n + 1]!, SIZE >> n];
    for (let i = 0; i < size * size; i++) {
      if (level[i * 4 + 3] !== 0) continue;
      // Beside a leaf its own colour, farther off that of the smaller picture.
      const [x, y] = [i % size, Math.floor(i / size)];
      const far = ((y >> 1) * (size >> 1) + (x >> 1)) * 4;
      let [r, g, b, beside] = [0, 0, 0, 0];
      for (let side = 0; side < 4; side++) {
        if (side === 0 ? x === 0 : side === 1 ? x === size - 1 : side === 2 ? y === 0 : y === size - 1) continue;
        const at = (i + (side === 0 ? -1 : side === 1 ? 1 : side === 2 ? -size : size)) * 4;
        if (!(level[at + 3]! > 0)) continue;
        r += level[at]!;
        g += level[at + 1]!;
        b += level[at + 2]!;
        beside++;
      }
      level[i * 4] = beside ? r / beside : coarser[far]!;
      level[i * 4 + 1] = beside ? g / beside : coarser[far + 1]!;
      level[i * 4 + 2] = beside ? b / beside : coarser[far + 2]!;
    }
  }
  return levels.map((level, n) => {
    const size = SIZE >> n;
    const more = n === 0 ? [1, 1, 1, 1] : shares(level, size, wanted);
    const out = new Uint8Array(level.length);
    for (let i = 0; i < out.length; i++) {
      const part = i % 4 === 3 ? ((i >> 2) % size >= size / 2 ? 1 : 0) + (i >= out.length / 2 ? 2 : 0) : -1;
      // Written out: the helper of three.js would bring all of it into the worker.
      out[i] = Math.round(255 * Math.min(1, Math.max(0, part < 0 ? level[i]! : level[i]! * more[part]!)));
    }
    return out;
  });
}

let map: { texture: DataTexture; drawn: Promise<void> } | null = null;

/** Made once and kept. A worker draws it, as it does the noise (`grain.ts`). `drawn`: it is there; before that every tree is bare. */
export function leafMap(): { texture: DataTexture; drawn: Promise<void> } {
  if (map) return map;
  const texture = new DataTexture(null, SIZE, SIZE);
  Object.assign(texture, { generateMipmaps: false, magFilter: LinearFilter, minFilter: LinearMipmapLinearFilter, colorSpace: SRGBColorSpace, anisotropy: 4 });
  const fill = (levels: Uint8Array<ArrayBuffer>[]): void => {
    texture.image.data = levels[0]!;
    texture.mipmaps = levels.map((data, n) => ({ data, width: SIZE >> n, height: SIZE >> n }));
    texture.needsUpdate = true;
  };
  const drawn = new Promise<Uint8Array<ArrayBuffer>[]>((done) => {
    // The unit tests have no workers.
    if (typeof Worker === 'undefined') return done(leafPixels());
    const worker = new Worker(new URL('./leaf.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<Uint8Array<ArrayBuffer>[]>) => done(e.data);
    worker.onerror = () => done(leafPixels());
  }).then(fill);
  return (map = { texture, drawn });
}
