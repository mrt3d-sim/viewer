import { gzipSync } from 'node:zlib';
import { Box2, Color, ShapeUtils, Triangle, Vector2, Vector3, type BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { facilityRect, inRect, WELLS, type Rect } from '../scene/layout';
import { forecourtTrees, heightAt } from './forecourts';
import { ISLAND as ROUNDABOUT, ISLAND_Y, POND } from './fountain';
import { KERB_M } from './furniture';
import { guideStrip, TILE_M } from './guideStrip';
import { landmarkGeometry, plainParts } from './landmarks';
import street from './street.json';
import { SURFACE } from './surfaces';
import { busLaneAt, CROSSING, DIVIDER, EDGE_M, GATES, groundAt, ISLAND, kerbAt, MEDIAN_Y, medianAt, ROAD, WALKS } from './thamrin';
import { corners, flatGeometry } from './worldGeometry';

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

/** In the order they are painted: the last one over a place is the one to be seen. */
const facesOf = ({ index, attributes: { position } }: BufferGeometry): Triangle[] =>
  Array.from({ length: index!.count / 3 }, (_, i) => new Triangle(...([0, 1, 2].map((k) => new Vector3().fromBufferAttribute(position!, index!.getX(i * 3 + k))) as [Vector3, Vector3, Vector3])));

/** The height of a triangle over a place, or null where it does not lie. */
function heightOver({ a, b, c }: Triangle, x: number, z: number): number | null {
  const area = (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z);
  const v = ((x - a.x) * (c.z - a.z) - (c.x - a.x) * (z - a.z)) / area;
  const w = ((b.x - a.x) * (z - a.z) - (x - a.x) * (b.z - a.z)) / area;
  return v >= 0 && w >= 0 && v + w <= 1 ? a.y + v * (b.y - a.y) + w * (c.y - a.y) : null;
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

  it('goes on where the street that is made in code ends, with every edge in its place', () => {
    const on = (layer: 'road' | 'busway', x: number, z: number): boolean =>
      street[layer].map((rings) => rings.map(corners)).some(([outline, ...holes]) => inside(new Vector2(x, -z), outline!) && !holes.some((h) => inside(new Vector2(x, -z), h)));
    for (const [end, x] of [[ROAD.x[0], ROAD.x[0] - 0.2], [ROAD.x[1], ROAD.x[1] + 0.2]] as const) {
      for (const side of [-1, 1] as const) {
        for (const [layer, z, outwards] of [['busway', medianAt(side, end), true], ['busway', busLaneAt(side, end), false], ['road', kerbAt(side, end), false]] as const) {
          expect([-0.15, 0.15].map((by) => on(layer, x, z + side * by)), `${layer} ${x} ${z}`).toEqual([!outwards, outwards]);
        }
      }
    }
    const corner = street.paving.flatMap((rings) => rings.flatMap(corners));
    for (const [x, z] of [...ISLAND, ...DIVIDER]) expect(Math.min(...corner.map((p) => Math.hypot(p.x - x, -p.y - z))), `${x} ${z}`).toBeLessThan(0.05);
    // And no corner of the map is forgotten; the island has two more there, where it meets our street.
    for (const [ours, more] of [[ISLAND, 2], [DIVIDER, 0]] as const) {
      const shape = street.paving.map(([outline]) => corners(outline!)).find((ring) => ring.some((p) => Math.hypot(p.x - ours[0]![0], -p.y - ours[0]![1]) < 0.05));
      expect(shape).toHaveLength(ours.length + more);
    }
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
      const [x, y, z] = [position!.getX(i), position!.getY(i), position!.getZ(i)];
      if (inRect(THAMRIN, x, z)) expect(y).toBeLessThanOrEqual(MEDIAN_Y);
      else if (x < -330 || x > ROAD.x[1]) expect(Math.hypot(x - ROUNDABOUT.x, z - ROUNDABOUT.z) < ROUNDABOUT.r ? [0, Math.fround(ISLAND_Y)] : [0]).toContain(y);
    }
    expect(Math.min(...facing(geometry))).toBeGreaterThanOrEqual(0);
  });

  it('pave the island of the pond from its basin to its kerb', () => {
    const faces = facesOf(flatGeometry(street));
    for (let turn = 0; turn < 360; turn += 11.25) {
      const [dx, dz] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
      for (const { x, z, r } of [{ ...POND, r: POND.r + 1.01 }, { ...ROUNDABOUT, r: ROUNDABOUT.r - KERB_M - 0.01 }]) {
        const heights = faces.map((face) => heightOver(face, x + r * dx, z + r * dz)).filter((y) => y !== null);
        expect(heights.at(-1), `${turn} degrees, ${r} m`).toBeCloseTo(ISLAND_Y, 4);
      }
      const under = [ROUNDABOUT.x + (ROUNDABOUT.r - KERB_M / 2) * dx, ROUNDABOUT.z + (ROUNDABOUT.r - KERB_M / 2) * dz] as const;
      expect(Math.max(0, ...faces.map((face) => heightOver(face, ...under) ?? 0)), 'it would be painted over the kerb').toBe(0);
    }
  });

  it('end with the strip for blind people, so that nothing is painted over it', () => {
    const { color } = flatGeometry(street).attributes;
    const yellow = new Color('#CDA648').toArray();
    for (let i = color!.count - 4 * guideStrip().length; i < color!.count; i++) yellow.forEach((c, k) => expect(color!.getComponent(i, k)).toBeCloseTo(c));
  });

  it('cover the street made in code from edge to edge at its heights, and leave every stair and lift open', () => {
    const faces = facesOf(flatGeometry(street));
    /** What is painted there, the last one on top. */
    const over = ({ x: [x0, x1], z: [z0, z1] }: Rect, [dx, dz]: [number, number], check: (x: number, z: number, heights: number[]) => void): void => {
      for (let x = x0 + dx / 3; x < x1; x += dx) {
        const near = faces.filter(({ a, b, c }) => Math.min(a.x, b.x, c.x) <= x && Math.max(a.x, b.x, c.x) >= x);
        for (let z = z0 + dz / 3; z < z1; z += dz) check(x, z, near.map((face) => heightOver(face, x, z)).filter((y) => y !== null));
      }
    };
    const wrong: string[] = [];
    for (const opening of OPENINGS) over(opening, [0.5, 0.5], (x, z, heights) => heights.length && wrong.push(`${x.toFixed(1)} ${z.toFixed(1)} is covered at ${heights.at(-1)}`));
    over(THAMRIN, [2.3, 0.61], (x, z, heights) => {
      if (OPENINGS.some((r) => inRect(r, x, z))) return;
      const [here, last] = [groundAt(x, z), heights.at(-1)];
      // Kerb stones are no flat shape, and nothing may be painted over their tops.
      const beside = Math.abs(z) > 5 && Math.sign(z) * (z - kerbAt(z < 0 ? -1 : 1, x));
      const stone = beside === false ? Math.min(groundAt(x, z - KERB_M), groundAt(x, z + KERB_M)) < here - 0.1 : beside > 0 && beside < EDGE_M;
      const right = stone ? last === undefined : last !== undefined && Math.abs(last - here) < 0.02;
      if (!right) wrong.push(`${x.toFixed(1)} ${z.toFixed(1)}: ${last}, not ${stone ? 'a kerb stone' : here}`);
    });
    // Beside it too the last one over a place is the one that one stands on.
    over({ x: [-293, 99], z: [-60, 60] }, [3.1, 0.37], (x, z, heights) => {
      if (z > WALKS[0] && z < WALKS[1]) return;
      const here = heightAt(x, z);
      const edges = [[KERB_M, 0], [-KERB_M, 0], [0, KERB_M], [0, -KERB_M]].some(([dx, dz]) => Math.abs(heightAt(x + dx!, z + dz!) - here) > 0.05);
      if (!edges && Math.abs((heights.at(-1) ?? 0) - here) > 0.02) wrong.push(`${x.toFixed(1)} ${z.toFixed(1)}: ${heights.at(-1)}, not ${here}`);
    });
    expect(wrong).toEqual([]);
  });

  it('know what they are made of by a number of their own, not by their colour', () => {
    const geometry = flatGeometry(street);
    const { index, attributes: { color } } = geometry;
    const faces = facesOf(geometry);
    const kind = (corner: number): number => color!.getW(index!.getX(corner)) - 1;
    for (let i = 0; i < index!.count; i += 3) expect([kind(i + 1), kind(i + 2)], 'no pattern runs into another').toEqual([kind(i), kind(i)]);
    const at = (x: number, z: number): number => kind(3 * faces.reduce((last, face, i) => (heightOver(face, x, z) === null ? last : i), -1));
    const x = -180;
    for (const side of [-1, 1] as const) {
      const over = [kerbAt(side, x) + side, kerbAt(side, x) - side * 0.8, busLaneAt(side, x) + side * 1.2, busLaneAt(side, x) - side].map((z) => at(x, z));
      expect(over).toEqual([SURFACE.slabs, SURFACE.worn, SURFACE.asphalt, SURFACE.concrete]);
    }
    expect(GATES.map(({ side, x: gate }) => at(gate, (side < 0 ? WALKS[0] : WALKS[1]) - side)), 'the driveways over the pavement').toEqual(GATES.map(() => SURFACE.concrete));
    const trees = [...Array.from({ length: street.trees.length / 2 }, (_, i) => [street.trees[i * 2]! / 10, street.trees[i * 2 + 1]! / 10] as const), ...forecourtTrees(false)];
    const beside: Rect = { x: [...ROAD.x], z: [WALKS[0] - 8, WALKS[1] + 8] };
    expect(trees.filter((tree) => inRect(beside, ...tree) && at(...tree) !== SURFACE.grass), 'every tree by the street stands in soil or grass').toEqual([]);
    const strip = guideStrip();
    expect(new Set(strip.map(({ x: [x0, x1], z: [z0, z1] }) => at((x0 + x1) / 2, (z0 + z1) / 2))), 'the strip for blind people').toEqual(new Set([SURFACE.tactile]));
    expect(at(CROSSING.x, kerbAt(-1, CROSSING.x) + 1), 'the first bar of the crossing').toBe(SURFACE.paint);
    // On the streets of the map: round the roundabout go the buses on concrete, then the rest.
    expect([-2, 2, 10].map((out) => at(ROUNDABOUT.x, ROUNDABOUT.z + ROUNDABOUT.r + out))).toEqual([SURFACE.slabs, SURFACE.concrete, SURFACE.asphalt]);
  });

  it('lay whole tiles on the strip for blind people', () => {
    const { index, attributes: { color, uv } } = flatGeometry(street);
    const rests = Array.from(index!.array).filter((i) => color!.getW(i) - 1 === SURFACE.tactile).flatMap((i) => [uv!.getX(i), uv!.getY(i)]).map((at) => at / TILE_M);
    const whole = (n: number): boolean => Math.abs(n - Math.round(n)) < 1e-3;
    // Along it a piece may end within a tile; across it none does.
    for (let i = 0; i < rests.length; i += 2) expect(whole(rests[i]!) || whole(rests[i + 1]!), `${rests[i]} ${rests[i + 1]}`).toBe(true);
  });

  it('are blocks that face outwards, closed on top, fainter towards the edge', () => {
    // 10 × 20 m, 30 m high, its corners in either order.
    for (const ring of [
      [0, 0, 100, 0, 0, 200, -100, 0],
      [0, 0, 0, 200, 100, 0, 0, -200],
    ]) {
      const geometry = landmarkGeometry(() => 0.25, plainParts({ blocks: [[30, ...ring]] }));
      geometry.computeBoundingBox();
      expect(geometry.boundingBox!.min.length()).toBe(0);
      expect(geometry.boundingBox!.max.toArray()).toEqual([10, 30, 20]);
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
