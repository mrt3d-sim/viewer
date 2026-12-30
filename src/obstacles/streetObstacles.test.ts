import { Box2, InstancedMesh, Matrix4, Mesh, Vector2, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { GROUND_Y } from '../scene/Ground';
import { inRect, STREET_Y, type Rect } from '../scene/layout';
import { forecourtFlats, heightAt } from '../world/forecourts';
import { landmarkGeometry, plainParts } from '../world/landmarks';
import type { P3 } from '../world/solid';
import street from '../world/street.json';
import { createStreetObjects, streetPieces } from '../world/streetObjects';
import { SURFACE } from '../world/surfaces';
import { GATES, kerbAt, OPENINGS, PAVEMENT_Y, ROAD, WALKS } from '../world/thamrin';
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

  it('has the forecourts at their heights, and nothing on their lanes, bays and driveways but two bars', () => {
    for (const [x, z] of [[-135, 30], [-200, 33], [-107, 60], [-338, 0], [-347, 3]] as const) expect(all.ground(x, z, STREET_Y), `${x} ${z}`).toBeCloseTo(GROUND_Y + heightAt(x, z));
    const asphalt = forecourtFlats().low.filter(({ surface }) => surface === SURFACE.asphalt).map(({ rings: [ring] }) => ring!);
    // From the lanes of the road on, over the cycle lane with its planters and over the pavement.
    const over = GATES.map(({ side, x, half }) => [new Vector2(x - half, -WALKS[side < 0 ? 0 : 1]), new Vector2(x + half, side * 3 - kerbAt(side, x))]);
    const met: string[] = [];
    for (const { min, max } of [...asphalt, ...over].map((points) => new Box2().setFromPoints(points))) {
      for (let x = min.x + 0.2; x < max.x; x += 0.5) for (let z = 0.2 - max.y; z < -min.y; z += 0.5) {
        const up = heightAt(x, z);
        const one = all.inTheWay(x, GROUND_Y + up, z, { r: 0.15, tall: 1.5 });
        // Some yards have beds, which lie a hand high.
        const [bed, bars] = [up === 0.12, Math.abs(z - 31.2) < 0.4 && x > 75 && x < 83];
        if (one && !bed && !bars) met.push(`${one.name} ${x.toFixed(1)} ${z.toFixed(1)}`);
      }
    }
    expect(met).toEqual([]);
  });

  it('has no step down beside a pavement but next to a driveway and at the ends of the street', () => {
    const open: string[] = [];
    for (const side of [-1, 1] as const) {
      const z = (side < 0 ? WALKS[0] : WALKS[1]) + side * 0.4;
      for (let x = ROAD.x[0] + 7.2; x < ROAD.x[1] - 1; x += 0.5) {
        // In the house of Entrance B the stairs begin.
        if (heightAt(x, z) === PAVEMENT_Y || OPENINGS.some((stair) => inRect(stair, x, z)) || GATES.some((gate) => gate.side === side && Math.abs(x - gate.x) < gate.half + 2.4)) continue;
        if (!all.inTheWay(x, GROUND_Y + PAVEMENT_Y, z, { r: 0.4, tall: 1 })) open.push(`${x.toFixed(1)} ${z}`);
      }
    }
    expect(open).toEqual([]);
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
