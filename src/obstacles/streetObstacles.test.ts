import { InstancedMesh, Matrix4, Mesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { GROUND_Y } from '../scene/Ground';
import { inRect, STREET_Y, type Rect } from '../scene/layout';
import { landmarkGeometry, plainParts } from '../world/landmarks';
import type { P3 } from '../world/solid';
import street from '../world/street.json';
import { createStreetObjects } from '../world/streetObjects';
import { ROAD } from '../world/thamrin';
import { markDrawn, metres } from './drawnCells';
import { Obstacles } from './obstacles';
import { stationObstacles } from './stationObstacles';
import { streetObstacles, vehiclesNow } from './streetObstacles';

const at_once = async (): Promise<void> => {};
const objects = await createStreetObjects(street, false, at_once);
const { group } = objects;
const all = new Obstacles([...stationObstacles(), ...(await streetObstacles(street, group, at_once))]);

/** The street over the station and the houses beside it: as far as people walk. */
const NEAR: Rect = { x: [ROAD.x[0] - 12, ROAD.x[1] + 5], z: [-52, 48] };
/** A field and its floor, for somebody who comes from the entrances. */
const floors = new Map<number, number>();
function floorOf(i: number, k: number): number {
  const key = i * 65536 + k;
  const known = floors.get(key) ?? all.ground(metres(i), metres(k), STREET_Y);
  floors.set(key, known);
  return known;
}

const SOLID = /^(street|panes|lamps|lanterns|trees-(far-)?[01]|palms)$/;
/** It gives way, moves or is only light: leaves and flowers (the hedge itself is in the street's own mesh), litter, water, shadows, smoke, what the wind takes. Vehicles tell where they stand themselves. */
const SOFT = /^(hedges|planters|bushes|flowers|leaves|litter|bag|pond|jets|glow|cover|cars|buses|.*-shades?|.*-smoke)$/;

function* triangles(mesh: Mesh): Generator<P3[]> {
  const { index, attributes: { position } } = mesh.geometry;
  const [place, p] = [new Matrix4(), new Vector3()];
  for (let n = 0; n < (mesh instanceof InstancedMesh ? mesh.count : 1); n++) {
    if (mesh instanceof InstancedMesh) mesh.getMatrixAt(n, place);
    for (let i = 0; i < index!.count; i += 3) yield [0, 1, 2].map((c) => { p.fromBufferAttribute(position!, index!.getX(i + c)).applyMatrix4(place); return [p.x, p.y + GROUND_Y, p.z]; });
  }
}

describe('what is solid in the street', () => {
  it('has all that is drawn there at the height of a body', () => {
    const drawn = new Map<string, string>();
    expect(group.children.map(({ name }) => name).filter((name) => SOLID.test(name) === SOFT.test(name)), 'neither solid nor soft').toEqual([]);
    const meshes = [...(group.children as Mesh[]).filter(({ name }) => SOLID.test(name)), ...[landmarkGeometry(() => 1), landmarkGeometry(() => 1, plainParts(street))].map((geometry) => Object.assign(new Mesh(geometry), { name: 'building' }))];
    for (const mesh of meshes) {
      for (const triangle of triangles(mesh)) {
        // The floors of the street lie up to 0.8 m apart: each field is looked at from its own.
        for (let y = GROUND_Y; y < STREET_Y + 0.05; y += 0.1) {
          markDrawn(triangle, y, (i, k) => {
            if (inRect(NEAR, metres(i), metres(k)) && Math.abs(floorOf(i, k) - y) < 0.051) drawn.set(`${i} ${k}`, mesh.name);
          });
        }
      }
    }
    expect(drawn.size).toBeGreaterThan(50_000);
    const missing = [...drawn].flatMap(([key, name]) => {
      const [i, k] = key.split(' ').map(Number) as [number, number];
      const [x, z] = [metres(i), metres(k)];
      return all.inTheWay(x, floorOf(i, k), z, { r: 0.1, tall: 1.9 }) ? [] : [`${name} ${x.toFixed(2)} ${z.toFixed(2)}`];
    });
    expect(missing).toEqual([]);
  });

  it('has the bus that stands at the bus station, and the cars where they are', () => {
    objects.update('12:00:00', 45, true, true);
    const now = vehiclesNow(group);
    expect(now.filter(({ name }) => name === 'cars').length).toBeGreaterThan(25);
    all.passing = now.filter(({ name }) => name === 'buses');
    const [x, z] = [-221, -4.8];
    const y = all.ground(x, z, STREET_Y);
    expect(all.inTheWay(x, y, z)?.name).toBe('buses');
    expect(all.inTheWay(x, y, z - 3.5), 'the lane beside it').toBeNull();
    all.passing = [];
    expect(all.inTheWay(x, y, z)).toBeNull();
  });
});
