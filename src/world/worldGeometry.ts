import { BufferGeometry, Color, Float32BufferAttribute, ShapeUtils, Vector2 } from 'three';

/** Corners of a closed line as x, z in tenths of a metre; each pair after the first is the step from the corner before. */
type Ring = readonly number[];

/** street.json; how it is made: its licence note beside it. */
export interface Street {
  /** Flat shapes, each an outline and its holes. */
  paving: readonly (readonly Ring[])[];
  road: readonly (readonly Ring[])[];
  green: readonly (readonly Ring[])[];
  water: readonly (readonly Ring[])[];
  /** Height in metres, then the outline. */
  blocks: readonly Ring[];
}

/** Painted in this order, all at one height. */
const FLAT = { paving: '#85837A', green: '#4A6340', road: '#3C3D40', water: '#4F7486' } as const;
const WALL = new Color('#9C9D9E');
/** The ground floor, which is darker: its height and shade. */
const FOOT_M = 4;
const FOOT_SHADE = 0.6;
const STOREY_M = 4;

/** As x and −z, like the shapes of the ground. */
export function corners(ring: Ring): Vector2[] {
  let x = 0;
  let z = 0;
  const out: Vector2[] = [];
  for (let i = 0; i < ring.length; i += 2) {
    x += ring[i]!;
    z += ring[i + 1]!;
    out.push(new Vector2(x / 10, -z / 10));
  }
  return out;
}

class Builder {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly color: number[] = [];
  readonly uv: number[] = [];
  readonly index: number[] = [];

  /** Returns its number. */
  vertex(p: Vector2, y: number, n: readonly [number, number, number], c: readonly number[], u: number, v: number): number {
    this.position.push(p.x, y, -p.y);
    this.normal.push(...n);
    this.color.push(...c);
    this.uv.push(u, v);
    return this.position.length / 3 - 1;
  }

  build(colorSize: number): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('normal', new Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute('color', new Float32BufferAttribute(this.color, colorSize));
    geometry.setAttribute('uv', new Float32BufferAttribute(this.uv, 2));
    geometry.setIndex(this.index);
    return geometry;
  }
}

const UP = [0, 1, 0] as const;

/** Roads, pavements, green and water: texture coordinates in metres, as the ground has them. */
export function flatGeometry(street: Street): BufferGeometry {
  const b = new Builder();
  for (const [layer, colour] of Object.entries(FLAT) as [keyof typeof FLAT, string][]) {
    const c = new Color(colour).toArray();
    for (const [outline, ...holes] of street[layer]) {
      const rings = [outline!, ...holes].map(corners);
      const first = b.position.length / 3;
      for (const p of rings.flat()) b.vertex(p, 0, UP, c, p.x, p.y);
      for (const [i, j, k] of ShapeUtils.triangulateShape(rings[0]!, rings.slice(1)) as [number, number, number][]) b.index.push(first + i, first + j, first + k);
    }
  }
  return b.build(3);
}

/** `clear`: how much of a block at a place is to be seen, 0 … 1 (haze). */
export function blockGeometry(street: Street, clear: (x: number, z: number) => number): BufferGeometry {
  const b = new Builder();
  street.blocks.forEach(([height, ...ring], n) => {
    const outline = corners(ring);
    if (ShapeUtils.isClockWise(outline)) outline.reverse();
    // No two neighbours the same.
    const tint = WALL.clone().multiplyScalar(0.92 + ((n * 0.618) % 1) * 0.16);
    const alpha = clear(outline[0]!.x, -outline[0]!.y);
    const shade = (k: number): number[] => [tint.r * k, tint.g * k, tint.b * k, alpha];
    const bands = [
      [0, FOOT_M, shade(FOOT_SHADE), shade(FOOT_SHADE)],
      [FOOT_M, height!, shade(0.85), shade(1)],
    ] as const;
    outline.forEach((from, i) => {
      const to = outline[(i + 1) % outline.length]!;
      const length = from.distanceTo(to);
      const out = [(to.y - from.y) / length, 0, (to.x - from.x) / length] as const;
      for (const [low, high, dark, light] of bands) {
        const v = b.vertex(from, low, out, dark, 0, low / STOREY_M);
        b.vertex(to, low, out, dark, 0, low / STOREY_M);
        b.vertex(to, high, out, light, 0, high / STOREY_M);
        b.vertex(from, high, out, light, 0, high / STOREY_M);
        b.index.push(v, v + 1, v + 2, v, v + 2, v + 3);
      }
    });
    const first = b.position.length / 3;
    for (const p of outline) b.vertex(p, height!, UP, shade(1.05), 0, 0.5);
    for (const [i, j, k] of ShapeUtils.triangulateShape(outline, []) as [number, number, number][]) b.index.push(first + i, first + j, first + k);
  });
  return b.build(4);
}
