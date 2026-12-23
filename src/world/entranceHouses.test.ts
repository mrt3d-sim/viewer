import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3, type BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { WELLS, type Rect } from '../scene/layout';
import { entranceHouses } from './entranceHouses';

const FLOOR = 0.8;
const houses = entranceHouses();
const solid = houses.solid.geometry();
const triangles = (g: BufferGeometry): number => g.index!.count / 3;
const body = new Mesh(solid, new MeshBasicMaterial({ side: DoubleSide }));

/** Whether something lies over this place, seen from the floor of the entrances. */
const covered = (x: number, z: number): boolean => new Raycaster(new Vector3(x, FLOOR, z), new Vector3(0, 1, 0)).intersectObject(body).length > 0;

function open({ x: [x0, x1], z: [z0, z1] }: Rect): string[] {
  const places: string[] = [];
  for (let i = 0; i <= 20; i++) {
    for (let k = 0; k <= 4; k++) {
      const [x, z] = [x0 + 0.02 + ((x1 - x0 - 0.04) * i) / 20, z0 + 0.02 + ((z1 - z0 - 0.04) * k) / 4];
      if (!covered(x, z)) places.push(`${x.toFixed(1)} ${z.toFixed(1)}`);
    }
  }
  return places;
}

describe('the houses over the entrances', () => {
  it.each([
    ['C', WELLS[3]!],
    ['D', WELLS[4]!],
    ['E', WELLS[5]!],
    ['F', WELLS[6]!],
  ])('no rain falls into the stairs of %s', (_, well) => {
    expect(open(well)).toEqual([]);
  });

  it('is light enough', () => {
    expect(triangles(solid) + triangles(houses.glass.geometry())).toBeLessThanOrEqual(7000);
  });
});
