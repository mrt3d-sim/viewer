import { InstancedMesh, Matrix4, Mesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { GROUND_Y } from '../scene/Ground';
import { inRect, STREET_Y, type Rect } from '../scene/layout';
import { landmarkGeometry, plainParts } from '../world/landmarks';
import type { P3 } from '../world/solid';
import street from '../world/street.json';
import { createStreetObjects, streetPieces } from '../world/streetObjects';
import { ROAD } from '../world/thamrin';
import { markDrawn, metres, PER_M } from './drawnCells';
import { Obstacles } from './obstacles';
import { stationObstacles } from './stationObstacles';
import { streetObstacles, vehiclesNow } from './streetObstacles';
import { unseen } from './testUnseen';

const at_once = async (): Promise<void> => {};
const objects = await createStreetObjects(street, false, at_once);
const { group } = objects;
let pauses = 0;
const pause = async (): Promise<void> => void pauses++;
await streetPieces(pause);
const forThePieces = pauses;
const list = await streetObstacles(street, group, pause);
const all = new Obstacles([...stationObstacles(), ...list]);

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
  it('lets pictures through while it is made', () => {
    expect(pauses - 2 * forThePieces).toBeGreaterThan(3);
  });

  /** The floors of the street lie up to 0.8 m apart. For each height of a floor, in steps of 0.1 m, the fields in which something shows over it, and of what it is. */
  const levels = Array.from({ length: Math.round((STREET_Y - GROUND_Y) * 10) + 1 }, () => new Map<string, string>());
  const levelOf = (y: number): number => Math.round((y - GROUND_Y) * 10);

  it('has all that is drawn there at the height of a body', () => {
    expect(group.children.map(({ name }) => name).filter((name) => SOLID.test(name) === SOFT.test(name)), 'neither solid nor soft').toEqual([]);
    const meshes = [...(group.children as Mesh[]).filter(({ name }) => SOLID.test(name)), ...[landmarkGeometry(() => 1), landmarkGeometry(() => 1, plainParts(street))].map((geometry) => Object.assign(new Mesh(geometry), { name: 'building' }))];
    for (const mesh of meshes) {
      for (const triangle of triangles(mesh)) {
        levels.forEach((drawn, n) => {
          markDrawn(triangle, GROUND_Y + n / 10, (i, k) => {
            if (inRect(NEAR, metres(i), metres(k))) drawn.set(`${i} ${k}`, mesh.name);
          });
        });
      }
    }
    // Each field is looked at from its own floor.
    const drawn = levels.flatMap((fields, n) => [...fields].filter(([key]) => levelOf(floorOf(...(key.split(' ').map(Number) as [number, number]))) === n));
    expect(drawn.length).toBeGreaterThan(50_000);
    const missing = drawn.flatMap(([key, name]) => {
      const [i, k] = key.split(' ').map(Number) as [number, number];
      const [x, z] = [metres(i), metres(k)];
      return all.inTheWay(x, floorOf(i, k), z, { r: 0.1, tall: 1.9 }) ? [] : [`${name} ${x.toFixed(2)} ${z.toFixed(2)}`];
    });
    expect(missing).toEqual([]);
  });

  it('has nothing there that nobody sees', () => {
    // Down in the openings only the station has something.
    const floorAt = (x: number, z: number): number => {
      const y = floorOf(Math.floor(x * PER_M), Math.floor(z * PER_M));
      return levels[levelOf(y)] ? y : NaN;
    };
    expect(unseen(all, list, floorAt, (y) => levels[levelOf(y)]!, NEAR)).toEqual([]);
  });

  it('has the crowns of the trees, for what flies', () => {
    for (const kind of ['trees-0', 'trees-1', 'palms']) {
      const place = new Matrix4();
      (group.getObjectByName(kind) as InstancedMesh).getMatrixAt(0, place);
      const { x, z } = new Vector3().setFromMatrixPosition(place);
      const y = GROUND_Y + (kind === 'palms' ? 7.8 : 5.4) * place.getMaxScaleOnAxis();
      expect(all.inTheWay(x + 1, y - 0.5, z, { r: 0.35, tall: 0.9 })?.name, kind).toBe(kind);
    }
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
