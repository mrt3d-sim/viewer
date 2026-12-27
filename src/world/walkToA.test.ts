import { Box3, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, MeshStandardMaterial, Raycaster, Triangle, Vector2, Vector3, type Group, type Intersection } from 'three';
import { describe, expect, it } from 'vitest';
import { FIGURE_RADIUS } from '../crowd/crowdMath';
import { ENTRANCES, grow, inRect, PASSAGES, WELLS, type EntranceLetter, type Rect } from '../scene/layout';
import { BLOCK_B, DOORS_B } from './entranceHouses';
import street from './street.json';
import { createStreetObjects } from './streetObjects';
import { CROSSING, ENTRANCE_Y, groundAt, kerbAt, ROAD, STOPS } from './thamrin';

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

/** Not the glow of the lamps, the jets and the shadow of the ground. */
const isLit = ({ material }: Mesh): boolean => material instanceof MeshLambertMaterial || material instanceof MeshStandardMaterial;

/** What a figure would run into on the straight way between two places. */
function inTheWay(group: Group, from: Vector2, to: Vector2): string[] {
  const along = to.clone().sub(from).normalize();
  return [0.3, 1, 1.7].flatMap((up) => {
    const ray = new Raycaster(new Vector3(from.x, groundAt(from.x, from.y) + up, from.y), new Vector3(along.x, 0, along.y), 0, from.distanceTo(to));
    const hits: Intersection[] = [];
    for (const mesh of group.children as Mesh[]) {
      if (!isLit(mesh)) continue;
      (mesh instanceof InstancedMesh ? InstancedMesh : Mesh).prototype.raycast.call(mesh as InstancedMesh, ray, hits);
    }
    return hits.map((h) => `${h.object.name} ${h.point.toArray().map((v) => v.toFixed(1)).join(' ')}`);
  });
}

const { group } = await createStreetObjects(street, true);

/** Before batch A7.2: 52.1 m and three turns, round the house and back. Since then one turn, and 19.0 m with the road at its true width (22.3 m from the kerb of the narrow road before it). */
describe('the walk from the crossing to Entrance A', () => {
  const kerb = new Vector2(CROSSING.x, kerbAt(-1, CROSSING.x));
  const house = PASSAGES.A[1]!;
  const standing = [...pairs(street.trees, 2), ...pairs(street.palms, 2), ...pairs(street.lanterns, 2), ...pairs(street.lamps, 3)].filter((r) => Math.hypot(r.x[0] - kerb.x, r.z[0] - kerb.y) < 80);

  it('is one turn to the right and then straight down the stairs', () => {
    expect(ENTRANCES['ENT-A'].rotationDeg, 'up is south').toBe(180);
    const { metres, turns } = walk(house, kerb, standing);
    expect(metres).toBeLessThanOrEqual(26);
    expect(turns).toBe(1);
  });

  it('has nothing standing in it', () => {
    const { way } = walk(house, kerb, standing);
    way.slice(1).forEach((to, i) => {
      const from = way[i]!;
      const along = to.clone().sub(from).normalize();
      const across = new Vector2(-along.y, along.x);
      for (const side of [-FIGURE_RADIUS, 0, FIGURE_RADIUS]) {
        const beside = across.clone().multiplyScalar(side);
        expect(inTheWay(group, from.clone().addScaledVector(along, 0.5).add(beside), to.clone().add(beside))).toEqual([]);
      }
    });
  });
});

/** The ground before the steps, as wide as they are: how far people walk straight in. */
const APPROACH_M = 4;

/** What of the street reaches into a box. */
function standingIn(group: Group, box: Box3): string[] {
  const centre = box.getCenter(new Vector3());
  const [place, foot, face] = [new Matrix4(), new Vector3(), new Triangle()];
  const reaches = (mesh: Mesh): boolean => {
    const { index, attributes: { position } } = mesh.geometry;
    for (let i = 0; i < index!.count; i += 3) {
      [face.a, face.b, face.c].forEach((corner, k) => corner.fromBufferAttribute(position!, index!.getX(i + k)).applyMatrix4(place));
      if (box.intersectsTriangle(face)) return true;
    }
    return false;
  };
  return (group.children as Mesh[]).flatMap((mesh) => {
    if (!isLit(mesh)) return [];
    if (!(mesh instanceof InstancedMesh)) return reaches((place.identity(), mesh)) ? ['the one mesh'] : [];
    return Array.from({ length: mesh.count }, (_, i) => {
      mesh.getMatrixAt(i, place);
      foot.setFromMatrixPosition(place);
      return foot.distanceTo(centre) < 15 && reaches(mesh) ? `${mesh.name} ${foot.x.toFixed(1)} ${foot.z.toFixed(1)}` : '';
    }).filter(Boolean);
  });
}

it('nothing stands before the steps of any entrance', () => {
  const found = Object.entries(ENTRANCES).filter(([id]) => id !== 'ENT-B').flatMap(([id, { rotationDeg }]) => {
    const out = new Vector2(1, 0).rotateAround(new Vector2(), (-rotationDeg * Math.PI) / 180).round();
    const houses = PASSAGES[id.slice(-1) as EntranceLetter].filter((house) => WELLS.some((well) => inRect(house, (well.x[0] + well.x[1]) / 2, (well.z[0] + well.z[1]) / 2)));
    return houses.map(({ x, z }) => {
      // The door of C stands before its top step; it has no steps outside.
      const before = id === 'ENT-C' ? 0 : FIRST_STEP_M;
      const reach = [before, before + APPROACH_M] as const;
      const [xs, zs] = out.x ? [reach.map((m) => x[out.x > 0 ? 1 : 0] + out.x * m), z] : [x, reach.map((m) => z[out.y > 0 ? 1 : 0] + out.y * m)];
      // To C people come over the floor of the bus station.
      const y = id === 'ENT-C' ? ENTRANCE_Y : groundAt((xs[0]! + xs[1]!) / 2, (zs[0]! + zs[1]!) / 2);
      // A pillar in line with the edge of the steps touches the box and does not stand in the way.
      return [id, ...standingIn(group, new Box3().setFromPoints([0, 1].map((i) => new Vector3(xs[i], y + (i ? 2 : 0.2), zs[i]))).expandByScalar(-1e-3))];
    });
  });
  expect(found).toEqual([['ENT-A'], ['ENT-C'], ['ENT-D'], ['ENT-E'], ['ENT-F']]);
  // Entrance B is a house: its three doors look to the road.
  const front = BLOCK_B.z[1];
  const y = groundAt(BLOCK_B.x[0], front + 1);
  expect(DOORS_B.map(([from, to]) => standingIn(group, new Box3(new Vector3(from, y + 0.2, front + FIRST_STEP_M), new Vector3(to, y + 2, front + FIRST_STEP_M + APPROACH_M))))).toEqual([[], [], []]);
});

it('the crossing is free from kerb to kerb, and so is the way from the side stops to a bus', () => {
  const [west, east] = [kerbAt(-1, CROSSING.x), kerbAt(1, CROSSING.x)];
  const ways = { crossing: [[CROSSING.x, 2.6], [west, east]], 'west stop': [[STOPS[0].x, 3.2], [west, west + 3]], 'east stop': [[STOPS[1].x, 3.2], [east - 3, east]] } as const;
  const found = Object.entries(ways).map(([name, [[x, half], [from, to]]]) => [name, ...standingIn(group, new Box3(new Vector3(x - half, ROAD.y + 0.2, from), new Vector3(x + half, ROAD.y + 2, to)))]);
  expect(found).toEqual([['crossing'], ['west stop'], ['east stop']]);
});
