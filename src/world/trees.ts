import { Color, IcosahedronGeometry, Matrix4, Quaternion, SphereGeometry, Vector3, type BufferGeometry } from 'three';
import { mulberry32 } from '../crowd/mulberry32';
import { SHINE, Solid, type P3 } from './solid';

const BARK = '#6B5A48';
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/** The lumps a crown is made of: middle and radius. */
const LUMPS: readonly (readonly [P3, number])[] = [
  [[0, 5.3, 0], 2.1],
  [[1.5, 4.7, 0.5], 1.6],
  [[-1.2, 4.8, 1.1], 1.6],
  [[-0.5, 4.6, -1.5], 1.6],
  [[0.3, 6.5, -0.2], 1.5],
];

/** Small faces round some lumps, each lit as if it lay on its lump, so that they read as something soft. */
function leaves(s: Solid, lumps: readonly (readonly [P3, number])[], count: number, size: number, color: string, seed: number, from = -1): void {
  const rand = mulberry32(seed);
  const area = lumps.reduce((sum, [, r]) => sum + r * r, 0);
  const forward = new Vector3(0, 0, 1);
  for (const [at, r] of lumps) {
    const n = Math.round((count * r * r) / area);
    for (let i = 0; i < n; i++) {
      const y = 1 - ((1 - from) * (i + 0.5)) / n;
      const out = new Vector3(Math.cos(i * GOLDEN) * Math.sqrt(1 - y * y), y, Math.sin(i * GOLDEN) * Math.sqrt(1 - y * y));
      const face = out.clone().add(new Vector3(rand() - 0.5, rand() - 0.3, rand() - 0.5).multiplyScalar(1.1)).normalize();
      const turn = new Quaternion().setFromUnitVectors(forward, face).multiply(new Quaternion().setFromAxisAngle(forward, rand() * Math.PI));
      const place = new Matrix4().compose(new Vector3(...at).addScaledVector(out, r * (0.9 + rand() * 0.16)), turn, new Vector3().setScalar(size * (0.75 + rand() * 0.5)));
      const corner = (cx: number, cy: number): P3 => new Vector3(cx, cy, 0).applyMatrix4(place).toArray();
      // Darker below and inside, where less sky is to be seen.
      const light = 0.62 + 0.15 * (out.y + 1) + rand() * 0.28;
      s.quad(corner(-0.5, 0), corner(0, -0.32), corner(0.5, 0), corner(0, 0.32), new Color(color).multiplyScalar(light), out.toArray(), SHINE.tree);
    }
  }
}

/** Closes the gaps between leaves. */
function core(r: number, at: P3, detail: number): BufferGeometry {
  const lump = new IcosahedronGeometry(r * 0.84, detail).translate(...at);
  return lump.setIndex(Array.from({ length: lump.attributes['position']!.count }, (_, i) => i));
}

/** A round tree, about 8 m high. `count`: how many leaves, so how heavy it is. */
export function roundTree(count: number): BufferGeometry {
  const tree = new Solid().tube([0, 0, 0], [0.05, 3.6, 0.05], 0.2, 0.13, 6, BARK);
  for (const [[x, y, z]] of LUMPS.slice(1, 4)) tree.tube([0.03, 2.7, 0.03], [x * 0.7, y - 0.7, z * 0.7], 0.09, 0.05, 5, BARK);
  for (const [at, r] of LUMPS) tree.add(core(r, at, count > 200 ? 1 : 0), '#364D28');
  leaves(tree, LUMPS, count, 12 / Math.sqrt(count), '#58763A', 7);
  return tree.geometry();
}

/** A low bush, a metre wide. Its leaves are pale: each one that is planted gets a colour, green or that of its flowers. */
export function bush(count: number): BufferGeometry {
  const lump = [0, 0.02, 0] as const;
  // Only its upper half shows.
  const plant = new Solid().add(new SphereGeometry(0.46, 6, 2, 0, Math.PI * 2, 0, Math.PI / 2).translate(...lump), '#4A5145');
  leaves(plant, [[lump, 0.52]], count, 0.34 * Math.sqrt(36 / count), '#F2F2EA', 13, 0);
  return plant.geometry();
}

/** A palm, about 9 m high. */
export function palm(): BufferGeometry {
  const tree = new Solid();
  const bend = (y: number): P3 => [0.012 * y * y * 0.6, y, 0];
  for (let i = 0; i < 4; i++) tree.tube(bend(i * 1.9), bend((i + 1) * 1.9), 0.17 - i * 0.015, 0.155 - i * 0.015, 7, '#8A7B66');
  const [hx, hy] = bend(7.6);
  const rand = mulberry32(3);
  for (let n = 0; n < 13; n++) {
    const turn = n * GOLDEN;
    const rise = 0.95 - (n / 13) * 1.1;
    const along = new Vector3(Math.cos(turn), 0, Math.sin(turn));
    const side = new Vector3(-Math.sin(turn), 0, Math.cos(turn));
    const spine = (t: number): Vector3 => along.clone().multiplyScalar(2.9 * t).add(new Vector3(hx, hy + rise * 1.6 * t - 2.3 * t * t, 0));
    const width = (t: number): number => 0.62 * Math.sin(Math.PI * Math.min(1, 0.14 + t * 0.86)) + 0.02;
    const color = new Color('#4B6A30').multiplyScalar(0.75 + rand() * 0.4);
    for (let k = 0; k < 5; k++) {
      for (const half of [-1, 1]) {
        const edge = (t: number): P3 => spine(t).addScaledVector(side, half * width(t)).add(new Vector3(0, -0.35 * width(t), 0)).toArray();
        const [from, to] = half > 0 ? [k / 5, (k + 1) / 5] : [(k + 1) / 5, k / 5];
        const [a, b, c, d] = [spine(from).toArray(), edge(from), edge(to), spine(to).toArray()] as const;
        const up = new Vector3(0, 0.9, 0).addScaledVector(side, half * 0.4).normalize();
        tree.quad(a, b, c, d, color, up.toArray(), SHINE.tree);
        tree.quad(d, c, b, a, color.clone().multiplyScalar(0.7), up.setY(0.25).normalize().toArray(), SHINE.tree);
      }
    }
  }
  return tree.geometry();
}
