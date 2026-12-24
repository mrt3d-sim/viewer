import { InstancedMesh, Matrix4, Mesh, Vector2, Vector3, type BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import street from './street.json';
import { createStreetObjects } from './streetObjects';
import { busLaneAt, DIVIDER, ISLAND, kerbAt, medianAt, ROAD } from './thamrin';
import { BUS, CAR } from './traffic';
import { corners } from './worldGeometry';

const { group, update } = await createStreetObjects(street, true);
const cars = group.getObjectByName('cars') as InstancedMesh;
const buses = group.getObjectByName('buses') as InstancedMesh;

interface Vehicle {
  name: string;
  half: typeof CAR | typeof BUS;
  /** Its corners on the ground. */
  corners: Vector3[];
  /** From the streets to its own place. */
  own: Matrix4;
}

/** In a bend the corners of a long bus swing this far over the edge of its lane. */
const SWING = 0.3;

function at(seconds: number): Vehicle[] {
  update('12:00:00', seconds);
  return ([[cars, CAR], [buses, BUS]] as const).flatMap(([mesh, half]) =>
    Array.from({ length: mesh.count }, (_, i) => {
      const place = new Matrix4();
      mesh.getMatrixAt(i, place);
      const own = place.clone().invert();
      return { name: `${mesh.name} ${i} at ${seconds} s`, half, own, corners: [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([x, z]) => new Vector3(x! * (half.long - SWING), 0, z! * (half.wide - SWING)).applyMatrix4(place)) };
    }),
  );
}

const inside = (x: number, z: number, ring: readonly { x: number; y: number }[]): boolean =>
  ring.reduce((odd, a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    return a.y > -z !== b.y > -z && x < ((b.x - a.x) * (-z - a.y)) / (b.y - a.y) + a.x ? !odd : odd;
  }, false);
const roads = [...street.road, ...street.busway].map((rings) => rings.map(corners));
const islands = [ISLAND, DIVIDER].map((line) => line.map(([x, z]) => new Vector2(x, -z)));

function onRoad(x: number, z: number, bus: boolean): boolean {
  if (islands.some((line) => inside(x, z, line))) return false;
  if (x < ROAD.x[0] || x > ROAD.x[1]) return roads.some(([outline, ...holes]) => inside(x, z, outline!) && !holes.some((hole) => inside(x, z, hole)));
  const side = z < 0 ? -1 : 1;
  const [median, lane, kerb] = [medianAt(side, x), busLaneAt(side, x), kerbAt(side, x)].map(Math.abs) as [number, number, number];
  return bus ? Math.abs(z) > median && Math.abs(z) < lane : Math.abs(z) > lane && Math.abs(z) < kerb;
}

/** Long enough for each to come where the next one began. */
const TIMES = Array.from({ length: 220 }, (_, i) => i / 2);

describe('the traffic', () => {
  it('stays on the roads, each kind in its lanes', () => {
    const off = TIMES.flatMap((t) => at(t).flatMap(({ name, half, corners: four }) => four.filter(({ x, z }) => !onRoad(x, z, half === BUS)).map(({ x, z }) => `${name}: ${x.toFixed(1)} ${z.toFixed(1)}`)));
    expect(off).toEqual([]);
  });

  it('nobody drives into another', () => {
    const p = new Vector3();
    const touching = TIMES.flatMap((t) => {
      const all = at(t);
      return all.flatMap((a) => all.filter((b) => a !== b && b.corners.some((corner) => {
        p.copy(corner).applyMatrix4(a.own);
        return Math.abs(p.x) < a.half.long + 1 && Math.abs(p.z) < a.half.wide + 0.3;
      })).map((b) => `${a.name}: ${b.name}`));
    });
    expect(touching).toEqual([]);
  });

  it('keeps to the left', () => {
    const [before, after] = [at(10), at(10.5)];
    before.forEach((vehicle, i) => {
      const { x, z } = vehicle.corners[0]!;
      const moved = after[i]!.corners[0]!.x - x;
      // In the ring and at the ends of the lanes the way is another one.
      if (x > ROAD.x[0] && x < ROAD.x[1]) expect(Math.sign(moved), vehicle.name).toBe(-Math.sign(z));
    });
  });

  it('is not there where people ask for less motion', () => {
    update('12:00:00', null);
    expect([cars.visible, buses.visible]).toEqual([false, false]);
    update('12:00:01', 7);
    expect([cars.visible, buses.visible]).toEqual([true, true]);
  });

  it('costs two draws and few triangles', () => {
    const drawn = [cars, buses].map((mesh) => ((mesh as Mesh<BufferGeometry>).geometry.index!.count / 3) * mesh.count);
    expect(drawn[0]! + drawn[1]!).toBeLessThan(12_000);
  });
});
