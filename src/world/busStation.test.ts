import { Box3, DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Triangle, Vector3, type BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { busStation } from './busStation';
import { SHINE } from './solid';
import { CROSSING, MEDIAN_Y, ROAD } from './thamrin';

const station = busStation(MEDIAN_Y);
const parts = [station.solid.geometry(), station.glass.geometry()];
const meshes = parts.map((part) => new Mesh(part, new MeshBasicMaterial({ side: DoubleSide })));

/** The heights over the road at which something lies over a place. */
const floors = (x: number, z: number): number[] =>
  new Raycaster(new Vector3(x, 30, z), new Vector3(0, -1, 0)).intersectObjects(meshes).map((hit) => +(hit.point.y - ROAD.y).toFixed(2));

/** How many triangles reach into a space, its heights over the road. */
function within([x0, y0, z0]: [number, number, number], [x1, y1, z1]: [number, number, number]): number {
  const space = new Box3(new Vector3(x0, ROAD.y + y0, z0), new Vector3(x1, ROAD.y + y1, z1));
  const t = new Triangle();
  let count = 0;
  for (const { attributes, index } of parts as (BufferGeometry & { index: NonNullable<BufferGeometry['index']> })[]) {
    for (let i = 0; i < index.count; i += 3) if (space.intersectsTriangle(t.setFromAttributeAndIndices(attributes['position']!, index.getX(i), index.getX(i + 1), index.getX(i + 2)))) count++;
  }
  return count;
}

describe('the bus station', () => {
  it('is 158 m long, from the deck that looks at the pond to the round nose over Entrance C', () => {
    const { position } = parts[0]!.attributes;
    const xs = Array.from({ length: position!.count }, (_, i) => i).filter((i) => position!.getY(i) > ROAD.y + 6).map((i) => position!.getX(i));
    expect(Math.min(...xs)).toBeCloseTo(-310.3, 0);
    expect(Math.max(...xs)).toBeCloseTo(-152, 0);
  });

  it.each([-280, -262, -240, -222, -206])('has a platform at the height of a bus and a deck over it at x %i', (x) => {
    expect(floors(x, -2.2)).toEqual(expect.arrayContaining([1.1, 7.7]));
  });

  it('lets people walk through to the other pavement, 4.5 m high', () => {
    expect(within([CROSSING.x - 2.3, 0.05, -18], [CROSSING.x + 2.3, 4.5, 18])).toBe(0);
    expect(floors(CROSSING.x, -0.4)).toContain(7.7);
  });

  it.each([
    ['west', -6.8, -2.9],
    ['east', 2.1, 6],
  ])('reaches out over the bus lane in the %s, but not below 4.2 m', (_, z0, z1) => {
    expect(within([ROAD.x[0], 0.05, z0], [-150, 4.2, z1])).toBe(0);
    expect(within([ROAD.x[0], 4.2, z0], [-150, 8, z1])).toBeGreaterThan(100);
  });

  it.each([
    ['west', -6.2],
    ['east', 5.4],
  ])('has a railing or a wall along the whole edge of the upper floor in the %s', (_, z) => {
    const open = Array.from({ length: 117 }, (_, i) => i - 281).filter((x) => !within([x, 8.2, z - 0.5], [x + 0.1, 8.7, z + 0.5]));
    expect(open).toEqual([]);
  });

  it('has no lamp that looks up', () => {
    const { color, normal } = parts[0]!.attributes;
    const lit = Array.from({ length: color!.count }, (_, i) => i).filter((i) => Math.round(color!.getW(i)) === 1 + SHINE.night);
    expect(lit.length).toBeGreaterThan(300);
    expect(lit.filter((i) => normal!.getY(i) > 0.01)).toEqual([]);
  });

  it('stays light', () => {
    expect(parts.reduce((sum, part) => sum + part.index!.count / 3, 0)).toBeLessThan(14_000);
  });
});
