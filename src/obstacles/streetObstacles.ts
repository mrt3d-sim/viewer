import { Matrix4, Vector3, type Group, type InstancedMesh } from 'three';
import { GROUND_Y } from '../scene/Ground';
import { inRect, type Rect } from '../scene/layout';
import { nextFrame } from '../scene/warmUp';
import { PLANT_FORMS } from '../world/foliage';
import { heightAt } from '../world/forecourts';
import { lantern, roadLamp } from '../world/furniture';
import { LANDMARK_PARTS, plainParts } from '../world/landmarks';
import type { P3 } from '../world/solid';
import { streetPieces } from '../world/streetObjects';
import { OPENINGS } from '../world/thamrin';
import type { Traffic } from '../world/traffic';
import type { Street } from '../world/worldGeometry';
import { rectangle, type Obstacle } from './obstacles';
import { obstaclesOf } from './pieces';

/** The ground of the city, as far as anybody comes. It is open over the stairs and lifts. */
const CITY: Rect = { x: [-900, 700], z: [-500, 500] };
export const cityGround: Obstacle = {
  name: 'ground',
  at: rectangle(CITY),
  low: GROUND_Y - 0.5,
  high: (x, z) => (OPENINGS.some((opening) => inRect(opening, x, z)) ? -Infinity : GROUND_Y + heightAt(x, z)),
};

/** What lies on the ground and is no higher is the ground: slabs, kerb stones. */
const LYING_M = 0.03;

/** The helmet of somebody on a scooter is so high over the road. */
const RIDER_M = 1.8;

/** So long the picture may stand still for this. */
const SLICE_MS = 8;

const up = ([x, y, z]: P3): P3 => [x, y + GROUND_Y, z];

/** Where each of the things in a mesh of many stands. */
const placesIn = (objects: Group, name: string): Matrix4[] => {
  const mesh = objects.getObjectByName(name) as InstancedMesh;
  return Array.from({ length: mesh.count }, (_, i) => {
    const place = new Matrix4();
    mesh.getMatrixAt(i, place);
    return place;
  });
};

/** Everybody who is on the road now or stands parked beside it, as `Obstacles.passing` takes it: as large as its model, mirrors and all. */
export function vehiclesNow({ everybody, parked, measures }: Pick<Traffic, 'everybody' | 'parked' | 'measures'>): Obstacle[] {
  // Who only comes in at the far end of the road is not whole yet.
  return [...everybody.filter(({ size }) => size > 0.99), ...parked].map(({ kind, now: { x, y, z, dx, dz }, rider }): Obstacle => {
    const { size: [long, wide, high], wheels: [wheel] } = measures[kind];
    // The middle of a scooter is under its rider and not under half its length.
    const front = rider ? wheel![0] + wheel![3] : long / 2;
    const at = ([[front, -wide / 2], [front - long, -wide / 2], [front - long, wide / 2], [front, wide / 2]] as const).map(([a, b]) => [x + dx * a - dz * b, z + dz * a + dx * b] as [number, number]);
    return { name: kind, at, low: GROUND_Y + y, high: GROUND_Y + y + (rider ? RIDER_M : high) };
  });
}

/**
 * What stands on the street, from the pieces it is drawn with (`objects`: the finished street), the lamps, the trees and the outlines of the buildings. Leaves, flowers, litter and water give way.
 * They are made once more for this: whoever only looks on needs none of it. `next`: waited for between two pieces, whenever the picture has stood still long enough.
 */
export async function streetObstacles(street: Street, objects: Group, next: () => Promise<void> = nextFrame): Promise<Obstacle[]> {
  const out: Obstacle[] = [cityGround];
  let since = performance.now();
  const add = async (list: Obstacle[]): Promise<void> => {
    out.push(...list);
    if (performance.now() - since < SLICE_MS) return;
    await next();
    since = performance.now();
  };
  const { solid, glass } = await streetPieces(next);
  for (const [name, of] of [['street', solid], ['pane', glass]] as const) {
    for (const { corners, triangles } of of.parts()) {
      if (corners.some(([x, y, z]) => y >= heightAt(x, z) + LYING_M)) await add(obstaclesOf(name, { corners: corners.map(up), triangles }));
    }
  }
  const at = new Vector3();
  for (const [name, one] of [['lamps', roadLamp()], ['lanterns', lantern()]] as const) {
    const parts = [...one.parts()];
    for (const place of placesIn(objects, name)) for (const { corners, triangles } of parts) await add(obstaclesOf(name, { corners: corners.map((p) => up(at.set(...p).applyMatrix4(place).toArray())), triangles }));
  }
  for (const [name, form] of [['trees-0', 0], ['trees-far-0', 0], ['trees-1', 1], ['trees-far-1', 1], ['palms', 2]] as const) {
    const { trunk, crown: [r, low, high] } = PLANT_FORMS[form]!;
    for (const place of placesIn(objects, name)) {
      const size = place.getMaxScaleOnAxis();
      const [x, y, z] = up(at.setFromMatrixPosition(place).toArray());
      await add([{ name, at: [[x, z]], r: trunk * size, low: y, high: y + low * size }, { name, at: [[x, z]], r: r * size, low: y + low * size, high: y + high * size }]);
    }
  }
  for (const [name, parts] of [['building', LANDMARK_PARTS], ['house', plainParts(street)]] as const) {
    for (const { from, top, outline } of parts) await add([{ name, at: outline.map(({ x, y }) => [x, -y]), low: GROUND_Y + from, high: GROUND_Y + top }]);
  }
  return out;
}
