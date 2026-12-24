import { gzipSync } from 'node:zlib';
import { Box2, ShapeUtils, Vector2, type BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { facilityRect, inRect, WELLS, type Rect } from '../scene/layout';
import street from './street.json';
import { groundAt, MEDIAN_Y, ROAD, thamrinFlats, WALKS } from './thamrin';
import { blockGeometry, corners, flatGeometry } from './worldGeometry';

/** The street that is made in code, with its pavements. */
const THAMRIN: Rect = { x: [...ROAD.x], z: [...WALKS] };
const OPENINGS: Rect[] = [...WELLS, facilityRect('LFT-2'), facilityRect('LFT-3')];

const inside = (p: Vector2, ring: Vector2[]): boolean =>
  ring.reduce((odd, a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    return a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x ? !odd : odd;
  }, false);

/** Every half metre of it, a little inside the edge. */
function* points({ x: [x0, x1], z: [z0, z1] }: Rect): Generator<Vector2> {
  for (let x = x0 + 0.25; x < x1; x += 0.5) for (let z = z0 + 0.25; z < z1; z += 0.5) yield new Vector2(x, -z);
}

/** The first point of the places that one of the shapes covers. */
function covered(places: Rect[], shapes: Vector2[][][]): string | null {
  for (const place of places) {
    const box = new Box2(new Vector2(place.x[0], -place.z[1]), new Vector2(place.x[1], -place.z[0]));
    const near = shapes.filter(([outline]) => new Box2().setFromPoints(outline!).intersectsBox(box));
    for (const p of points(place)) {
      if (near.some(([outline, ...holes]) => inside(p, outline!) && !holes.some((h) => inside(p, h)))) return `${p.x} ${-p.y}`;
    }
  }
  return null;
}

/** What a triangle faces by the order of its corners, times its normals. Above 0: the side that is drawn is the one that is lit. */
function facing(geometry: BufferGeometry): number[] {
  const { position, normal } = geometry.attributes;
  const index = geometry.index!;
  return Array.from({ length: index.count / 3 }, (_, t) => {
    const [a, b, c] = [0, 1, 2].map((k) => index.getX(t * 3 + k)) as [number, number, number];
    const side = (i: number): [number, number, number] => [position!.getX(i) - position!.getX(a), position!.getY(i) - position!.getY(a), position!.getZ(i) - position!.getZ(a)];
    const [u, v] = [side(b), side(c)];
    return (u[1] * v[2] - u[2] * v[1]) * normal!.getX(a) + (u[2] * v[0] - u[0] * v[2]) * normal!.getY(a) + (u[0] * v[1] - u[1] * v[0]) * normal!.getZ(a);
  });
}

describe('street.json', () => {
  const flat = (['paving', 'road', 'busway', 'green', 'water'] as const).flatMap((k) => street[k].map((rings) => rings.map(corners)));
  const blocks = street.blocks.map(([, ...ring]) => [corners(ring)]);

  it('is small and holds shapes and heights only, so no name', () => {
    const text = JSON.stringify(street);
    expect(gzipSync(text).length).toBeLessThan(15_000);
    const keys = ['blocks', 'busway', 'green', 'lamps', 'lanterns', 'palms', 'paving', 'road', 'trees', 'water', 'zebra'];
    expect(Object.keys(street).sort()).toEqual(keys);
    expect(text.replace(new RegExp(`"(${keys.join('|')})"`, 'g'), '')).toMatch(/^[\d,:[\]{}-]+$/);
  });

  it('has blocks of a real size, none over 60 m', () => {
    for (const [height, ...ring] of street.blocks) {
      expect(height).toBeGreaterThan(0);
      expect(height).toBeLessThanOrEqual(60);
      expect(Math.abs(ShapeUtils.area(corners(ring)))).toBeGreaterThan(70);
    }
  });

  it('lays nothing over the street that is made in code, or over a stair, escalator or lift', () => {
    expect(covered([THAMRIN, ...OPENINGS], flat)).toBeNull();
    expect(covered([THAMRIN, ...OPENINGS], blocks)).toBeNull();
  });

  it('has crossings that lie on a road from side to side', () => {
    const roads = street.road.map((rings) => rings.map(corners));
    expect(street.zebra.length / 4).toBe(4);
    for (let i = 0; i < street.zebra.length; i += 4) {
      const [x, z, turn, length] = [street.zebra[i]! / 10, street.zebra[i + 1]! / 10, (street.zebra[i + 2]! * Math.PI) / 180, street.zebra[i + 3]! / 10];
      for (const along of [-0.4, 0, 0.4]) {
        const p = new Vector2(x + Math.cos(turn) * length * along, -(z + Math.sin(turn) * length * along));
        expect(roads.some(([outline, ...holes]) => inside(p, outline!) && !holes.some((h) => inside(p, h))), `${p.x} ${-p.y}`).toBe(true);
      }
    }
  });
});

describe('the shapes of the streets', () => {
  it('lie flat and face up, those of the map on the ground', () => {
    const geometry = flatGeometry(street);
    const { position } = geometry.attributes;
    for (let i = 0; i < position!.count; i++) {
      if (inRect(THAMRIN, position!.getX(i), position!.getZ(i))) expect(position!.getY(i)).toBeLessThanOrEqual(MEDIAN_Y);
      else if (position!.getX(i) < -330 || position!.getX(i) > ROAD.x[1]) expect(position!.getY(i)).toBe(0);
    }
    expect(Math.min(...facing(geometry))).toBeGreaterThanOrEqual(0);
  });

  it('cover the street made in code from edge to edge at its heights, and leave the stairs and lifts open', () => {
    const flats = thamrinFlats().map(({ rings, y }) => ({ rings, y, box: new Box2().setFromPoints(rings[0]!) }));
    const wrong: string[] = [];
    for (let x = ROAD.x[0] + 0.7; x < ROAD.x[1]; x += 2.3) {
      for (let z = WALKS[0] + 0.23; z < WALKS[1]; z += 0.61) {
        const p = new Vector2(x, -z);
        const over = flats.filter(({ rings: [outline, ...holes], box }) => box.containsPoint(p) && inside(p, outline!) && !holes.some((h) => inside(p, h))).map(({ y }) => y(x));
        const right = OPENINGS.some((r) => inRect(r, x, z)) ? over.length === 0 : Math.abs(Math.max(...over) - groundAt(x, z)) < 0.02;
        if (!right) wrong.push(`${x.toFixed(1)} ${z.toFixed(1)}: ${over.join(' ')}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('are blocks that face outwards, closed on top, fainter with the haze', () => {
    // 10 × 20 m, 30 m high, its corners in either order.
    for (const ring of [
      [0, 0, 100, 0, 0, 200, -100, 0],
      [0, 0, 0, 200, 100, 0, 0, -200],
    ]) {
      const geometry = blockGeometry({ ...street, blocks: [[30, ...ring]] }, () => 0.25);
      geometry.computeBoundingBox();
      expect(geometry.boundingBox).toMatchObject({ min: { x: 0, y: 0, z: 0 }, max: { x: 10, y: 30, z: 20 } });
      expect(Math.min(...facing(geometry))).toBeGreaterThan(0);
      expect(geometry.index!.count / 3, 'two bands on four sides, and the roof').toBe(4 * 2 * 2 + 2);
      const { normal, position, color } = geometry.attributes;
      for (let i = 0; i < position!.count; i++) {
        if (normal!.getY(i) === 0) expect((position!.getX(i) - 5) * normal!.getX(i) + (position!.getZ(i) - 10) * normal!.getZ(i), 'outwards').toBeGreaterThan(0);
        expect(color!.getW(i)).toBe(0.25);
      }
    }
  });
});
