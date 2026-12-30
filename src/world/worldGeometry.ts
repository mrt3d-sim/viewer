import { BufferGeometry, Color, Float32BufferAttribute, MathUtils, ShapeUtils, Vector2 } from 'three';
import { forecourtFlats, forecourtTrees, pits } from './forecourts';
import { ISLAND } from './fountain';
import { TACTILE } from './furniture';
import { PLATES } from './entranceHouses';
import { guideStrip, TILE_M } from './guideStrip';
import { SURFACE, type Surface } from './surfaces';
import { box, GRASS, PAVEMENT_Y, thamrinFlats } from './thamrin';

/** Corners of a closed line as x, z in tenths of a metre; each pair after the first is the step from the corner before. */
type Ring = readonly number[];

/** street.json; how it is made: its licence note beside it. */
export interface Street {
  /** Flat shapes, each an outline and its holes. */
  paving: readonly (readonly Ring[])[];
  road: readonly (readonly Ring[])[];
  busway: readonly (readonly Ring[])[];
  green: readonly (readonly Ring[])[];
  water: readonly (readonly Ring[])[];
  /** Height in metres, then the outline. */
  blocks: readonly Ring[];
  /** x, z of each in tenths of a metre. */
  trees: readonly number[];
  palms: readonly number[];
  lanterns: readonly number[];
  /** x, z, and where its arm points, in degrees from +x towards +z. */
  lamps: readonly number[];
  /** Of each crossing: x, z of its middle, the way people walk in degrees, its length in tenths of a metre. */
  zebra: readonly number[];
}

/** When the roads and all that is flat are drawn: before the shadows of what moves, which darken them. */
export const ROAD_ORDER = -0.35;

/** Painted in this order, all at one height. */
const FLAT = {
  paving: ['#55534E', SURFACE.slabs],
  green: [GRASS, SURFACE.grass],
  road: ['#3C3D40', SURFACE.asphalt],
  busway: ['#8B8A84', SURFACE.concrete],
  water: ['#4F7486', SURFACE.plain],
} as const;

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

export class Builder {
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
const PAINT = '#DEDCD2';
const CROSSING_M = 4;
/** On the road round the pond, as distances from the middle of the island: the outer edge of the concrete lane for buses, and the lines between the others (`assumption`). */
const BUS_RING = 57;
const LANE_LINES = [60.6, 64.2];

/** White paint on the roads of the map: corners as x and −z. */
function paint(street: Street): Vector2[][] {
  const out: Vector2[][] = [];
  const bar = (x: number, z: number, degrees: number, length: number, width: number): void => {
    const a = (degrees * Math.PI) / 180;
    const [ux, uz] = [Math.cos(a), Math.sin(a)];
    const at = (l: number, w: number): Vector2 => new Vector2(x + ux * l - uz * w, -(z + uz * l + ux * w));
    out.push([at(-length / 2, -width / 2), at(length / 2, -width / 2), at(length / 2, width / 2), at(-length / 2, width / 2)]);
  };
  for (let i = 0; i < street.zebra.length; i += 4) {
    const [x, z, turn, length] = [street.zebra[i]! / 10, street.zebra[i + 1]! / 10, street.zebra[i + 2]!, street.zebra[i + 3]! / 10];
    const a = (turn * Math.PI) / 180;
    const bars = Math.floor(length);
    for (let k = 0; k < bars; k++) {
      const along = k - (bars - 1) / 2;
      bar(x + Math.cos(a) * along, z + Math.sin(a) * along, turn + 90, CROSSING_M, 0.5);
    }
  }
  for (const r of LANE_LINES) {
    const dashes = Math.round((2 * Math.PI * r) / 9);
    for (let i = 0; i < dashes; i++) {
      const a = (i / dashes) * 360;
      bar(ISLAND.x + r * Math.cos((a * Math.PI) / 180), ISLAND.z + r * Math.sin((a * Math.PI) / 180), a + 90, 3, 0.16);
    }
  }
  return out;
}

/** Roads, pavements, green, water and the paint on the roads: texture coordinates in metres, as the ground has them. */
export function flatGeometry(street: Street): BufferGeometry {
  const b = new Builder();
  const lay = (colour: string, surface: Surface, [outline, ...holes]: Vector2[][], y: (x: number, z: number) => number, from: readonly [number, number] = [0, 0]): void => {
    const c = [...new Color(colour).toArray(), 1 + surface];
    const first = b.position.length / 3;
    for (const p of [outline!, ...holes].flat()) b.vertex(p, y(p.x, -p.y), UP, c, p.x - from[0], p.y - from[1]);
    for (const [i, j, k] of ShapeUtils.triangulateShape(outline!, holes) as [number, number, number][]) b.index.push(first + i, first + j, first + k);
  };
  for (const [layer, [colour, surface]] of Object.entries(FLAT) as [keyof typeof FLAT, readonly [string, Surface]][]) for (const rings of street[layer]) lay(colour, surface, rings.map(corners), () => 0);
  const ring = (r: number): Vector2[] => Array.from({ length: 96 }, (_, i) => new Vector2(r, 0).rotateAround(new Vector2(), (i / 48) * Math.PI).add(new Vector2(ISLAND.x, -ISLAND.z)));
  lay(...FLAT.busway, [ring(BUS_RING), ring(ISLAND.r - 1)], () => 0);
  for (const bar of paint(street)) lay(PAINT, SURFACE.paint, [bar], () => 0);
  const { low, high } = forecourtFlats();
  const trees = [street.trees, street.palms].flatMap((flat) => Array.from({ length: flat.length / 2 }, (_, i) => [flat[2 * i]! / 10, flat[2 * i + 1]! / 10] as const));
  for (const { color, surface = SURFACE.plain, rings, y } of [...low, ...thamrinFlats(), ...high, ...pits([...trees, ...forecourtTrees(false)])]) lay(color, surface, rings, y);
  // Its tiles begin at its own edge: less than one of them off the measure of the ground, which goes for all else.
  for (const piece of [...PLATES, ...guideStrip()]) lay(TACTILE, SURFACE.tactile, [box(piece)], () => PAVEMENT_Y, [MathUtils.euclideanModulo(piece.x[0], TILE_M), MathUtils.euclideanModulo(-piece.z[1], TILE_M)]);
  return b.build(4);
}
