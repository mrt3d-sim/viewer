import type { BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { facilityRect, inRect, PASSAGES, WELLS, type Rect } from '../scene/layout';
import { entranceHouses } from './entranceHouses';
import { groundAt } from './thamrin';

const FLOOR = 0.8;
const { solid, glass, lamps } = entranceHouses();
const parts = solid.geometry();
const triangles = (g: BufferGeometry): number => g.index!.count / 3;
const [LIFT_DE, LIFT_B] = [facilityRect('LFT-2'), facilityRect('LFT-3')];

/** The corners of every face that is not upright, as x, y, z. */
const faces = Array.from({ length: triangles(parts) }, (_, i) =>
  [0, 1, 2].map((k) => {
    const at = parts.index!.getX(i * 3 + k);
    return [parts.attributes.position!.getX(at), parts.attributes.position!.getY(at), parts.attributes.position!.getZ(at)] as const;
  }),
).filter(([a, b, c]) => Math.abs((b![0] - a![0]) * (c![2] - a![2]) - (c![0] - a![0]) * (b![2] - a![2])) > 1e-9);

/** At what heights a ray straight up through this place meets a house. */
function heights(x: number, z: number): number[] {
  return faces.flatMap(([a, b, c]) => {
    const [ux, uz, vx, vz] = [b![0] - a![0], b![2] - a![2], c![0] - a![0], c![2] - a![2]];
    const area = ux * vz - vx * uz;
    const v = ((x - a![0]) * vz - (z - a![2]) * vx) / area;
    const w = ((z - a![2]) * ux - (x - a![0]) * uz) / area;
    return v < 0 || w < 0 || v + w > 1 ? [] : [a![1] + (b![1] - a![1]) * v + (c![1] - a![1]) * w];
  });
}
const grid = ({ x: [x0, x1], z: [z0, z1] }: Rect, step = 0.5): [number, number][] => {
  const along = (from: number, to: number): number[] => {
    const n = Math.ceil((to - from) / step);
    return Array.from({ length: n + 1 }, (_, i) => from + 0.02 + ((to - from - 0.04) * i) / n);
  };
  return along(x0, x1).flatMap((x) => along(z0, z1).map((z): [number, number] => [x, z]));
};

/** The canopy of Entrance A stands in the station file (SHELL-entrance-A); there it reaches this far round the passage of its stairs. */
const arm = PASSAGES.A[1]!;
const CANOPY_A: Rect = { x: [arm.x[0] - 1.4, WELLS[0]!.x[1] + 0.4], z: [arm.z[0] - 0.3, arm.z[1] + 0.3] };

describe('the houses of the entrances', () => {
  const openings: [string, Rect][] = [...WELLS.map((well, i): [string, Rect] => [`the stairs of ${'ABBCDEF'[i]!} (${i})`, well]), ['the lift between D and E', LIFT_DE], ['the lift in B', LIFT_B]];
  it.each(openings)('no rain falls into %s', (_, opening) => {
    const covered = (x: number, z: number): boolean => inRect(CANOPY_A, x, z) || heights(x, z).some((y) => y > 0.1);
    expect(grid(opening).filter(([x, z]) => !covered(x, z))).toEqual([]);
  });

  it('nothing hangs into a stairwell or stands in it', () => {
    for (const [i, well] of WELLS.entries()) {
      const inside: Rect = { x: [well.x[0] + 0.05, well.x[1] - 0.05], z: [well.z[0] + 0.05, well.z[1] - 0.05] };
      for (const [x, z] of grid(inside)) expect(heights(x, z).filter((y) => y < 0.1), `${i}: ${x} ${z}`).toEqual([]);
    }
  });

  it.each([
    ['C', -146.4, 0.55],
    ['D', -90.3, 21.7],
    ['E', -26.4, 22.2],
    ['F', 86, 20.3],
    ['B at its stair', 33.6, -43],
    ['B at its escalator', 63.2, -42.5],
    ['B at its lift', 46.6, -27.2],
    ['the lift between D and E', -57, 22.2],
  ])('people stand on the floor of %s, with room over their heads', (_, x, z) => {
    const [under, over] = [heights(x, z).filter((y) => y < FLOOR + 0.1), heights(x, z).filter((y) => y > FLOOR + 0.1)];
    expect(Math.max(...under)).toBeCloseTo(FLOOR);
    expect(Math.min(...over)).toBeGreaterThan(FLOOR + 2.3);
  });

  it('keeps clear of the lanes and lights only floors', () => {
    const { position } = parts.attributes;
    for (let i = 0; i < position!.count; i++) {
      const [x, z] = [position!.getX(i), position!.getZ(i)];
      const onRoad = Math.abs(groundAt(x, z) - 0.2) < 1e-6;
      expect(onRoad && position!.getY(i) < 4.2, `${x.toFixed(2)} ${z.toFixed(2)}`).toBe(false);
    }
    // The lamp of the way to C hangs over the platform of the bus station.
    for (const [x, y, z] of lamps.filter(([x]) => x > -152)) expect(Math.min(...heights(x, z).map((h) => Math.abs(h - y))), `${x} ${z}`).toBeLessThan(0.03);
  });

  it('is light enough', () => {
    expect(triangles(parts) + triangles(glass.geometry())).toBeLessThanOrEqual(7000);
  });
});
