import { InstancedMesh, Mesh, MeshStandardMaterial, Raycaster, Vector2, Vector3, type Intersection } from 'three';
import { describe, expect, it } from 'vitest';
import { FIGURE_RADIUS } from '../crowd/crowdMath';
import { ENTRANCES, grow, inRect, PASSAGES, type Rect } from '../scene/layout';
import street from './street.json';
import { createStreetObjects, groundAt } from './streetObjects';

/** The tactile strip before the lower step lies this far before the house; the handrails of the steps begin behind it. */
const FIRST_STEP_M = 1.6;
const STRIP_M = 0.6;
/** A bend sharper than this is a turn. */
const TURN = Math.PI / 4;
/** Off the crossing to the west pavement. */
const WEST = new Vector2(0, -1);
/** Entrance A goes down to the north. */
const NORTH = new Vector2(1, 0);

/** Whether the straight way from a to b leads through the inside of a rect. */
function through(r: Rect, a: Vector2, b: Vector2): boolean {
  for (let k = 0.001; k < 1; k += 0.001) if (inRect(r, a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, 1e-3)) return true;
  return false;
}

/** The shortest way on foot from the west end of the crossing to the first step, round the house and what stands on the pavement; x, z. */
function walk(house: Rect, from: Vector2, standing: Rect[]): { way: Vector2[]; metres: number; turns: number } {
  const step = new Vector2(house.x[0] - FIRST_STEP_M, (house.z[0] + house.z[1]) / 2);
  const solid = [{ x: [step.x + STRIP_M, house.x[1]], z: house.z } as Rect, ...standing].map((r) => grow(r, FIGURE_RADIUS));
  const places = [from, step, ...solid.flatMap(({ x, z }) => x.flatMap((px) => z.map((pz) => new Vector2(px, pz))))];
  const best = places.map((_, i) => ({ metres: i === 0 ? 0 : Infinity, way: [from] }));
  const open = new Set(places.keys());
  while (open.size) {
    const at = [...open].reduce((a, b) => (best[b]!.metres < best[a]!.metres ? b : a));
    if (at === 1 || best[at]!.metres === Infinity) break;
    open.delete(at);
    for (const to of open) {
      const metres = best[at]!.metres + places[at]!.distanceTo(places[to]!);
      if (metres < best[to]!.metres && !solid.some((r) => through(r, places[at]!, places[to]!))) best[to] = { metres, way: [...best[at]!.way, places[to]!] };
    }
  }
  const { metres, way } = best[1]!;
  const headings = [WEST, ...way.slice(1).map((p, i) => p.clone().sub(way[i]!)), NORTH];
  return { way, metres, turns: headings.slice(1).filter((h, i) => Math.abs(h.angleTo(headings[i]!)) > TURN).length };
}

const pairs = (flat: readonly number[], size: number): Rect[] =>
  Array.from({ length: flat.length / size }, (_, i) => grow({ x: [flat[i * size]! / 10, flat[i * size]! / 10], z: [flat[i * size + 1]! / 10, flat[i * size + 1]! / 10] }, 0.2));

/** Before batch A7.2: 52.1 m and three turns, round the house and back. Now, with the road at its true width: 19.0 m and one turn. */
describe('the walk from the crossing to Entrance A', () => {
  const [x, z, , length] = street.zebra as unknown as [number, number, number, number];
  const kerb = new Vector2(x / 10, (z - length / 2) / 10);
  const house = PASSAGES.A[1]!;
  const standing = [...pairs(street.trees, 2), ...pairs(street.palms, 2), ...pairs(street.lanterns, 2), ...pairs(street.lamps, 3)].filter((r) => Math.hypot(r.x[0] - kerb.x, r.z[0] - kerb.y) < 80);

  it('is one turn to the right and then straight down the stairs', () => {
    expect(ENTRANCES['ENT-A'].rotationDeg, 'up is south').toBe(180);
    const { metres, turns } = walk(house, kerb, standing);
    expect(metres).toBeLessThanOrEqual(26);
    expect(turns).toBe(1);
  });

  it('was far and led back before batch A7.2', () => {
    const { metres, turns } = walk({ x: [-236, -207.52], z: house.z }, new Vector2(-189, -10), []);
    expect(metres).toBeCloseTo(52.1, 1);
    expect(turns).toBe(3);
  });

  it('has nothing standing in it', async () => {
    const { group, dispose } = await createStreetObjects(street, true);
    const { way } = walk(house, kerb, standing);
    way.slice(1).forEach((to, i) => {
      const from = way[i]!;
      const along = to.clone().sub(from).normalize();
      for (const side of [-FIGURE_RADIUS, 0, FIGURE_RADIUS]) {
        for (const up of [0.3, 1, 1.7]) {
          const [px, pz] = [from.x + along.x * 0.5 - along.y * side, from.y + along.y * 0.5 + along.x * side];
          const ray = new Raycaster(new Vector3(px, groundAt(px, pz) + up, pz), new Vector3(along.x, 0, along.y), 0, from.distanceTo(to) - 0.5);
          const hits: Intersection[] = [];
          for (const mesh of group.children as Mesh[]) {
            if (!(mesh.material instanceof MeshStandardMaterial)) continue;
            (mesh instanceof InstancedMesh ? InstancedMesh : Mesh).prototype.raycast.call(mesh as InstancedMesh, ray, hits);
          }
          expect(hits.map((h) => `${h.object.name} ${h.point.toArray().map((v) => v.toFixed(1)).join(' ')}`)).toEqual([]);
        }
      }
    });
    dispose();
  });
});
