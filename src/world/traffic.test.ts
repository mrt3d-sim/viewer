import { InstancedMesh, Matrix4, Vector2, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { presetPose } from '../camera/presets';
import { GROUND_Y } from '../scene/Ground';
import street from './street.json';
import { ARCHES } from './busStation';
import { SHINE } from './solid';
import { createStreetObjects } from './streetObjects';
import { busLaneAt, DIVIDER, ISLAND, kerbAt, medianAt, ROAD } from './thamrin';
import { BUS, CAR, STOP_S } from './traffic';
import { corners, ROAD_ORDER } from './worldGeometry';

const { group, update } = await createStreetObjects(street, true);
const cars = group.getObjectByName('cars') as InstancedMesh;
const buses = group.getObjectByName('buses') as InstancedMesh;

interface Vehicle {
  name: string;
  half: typeof CAR | typeof BUS;
  high: number;
  /** Its corners on the ground. */
  corners: Vector3[];
  /** From the streets to its own place. */
  own: Matrix4;
}

const [CAR_TOP, BUS_TOP] = [cars, buses].map(({ geometry }) => {
  geometry.computeBoundingBox();
  return geometry.boundingBox!.max.y;
}) as [number, number];
/** In a bend the corners of a long bus swing this far over the edge of its lane; those of a car never do. */
const SWING = 0.3;

function at(seconds: number): Vehicle[] {
  update('12:00:00', seconds);
  return ([[cars, CAR, CAR_TOP, 0], [buses, BUS, BUS_TOP, SWING]] as const).flatMap(([mesh, half, high, swing]) =>
    Array.from({ length: mesh.count }, (_, i) => {
      const place = new Matrix4();
      mesh.getMatrixAt(i, place);
      const own = place.clone().invert();
      return { name: `${mesh.name} ${i} at ${seconds} s`, half, high, own, corners: [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([x, z]) => new Vector3(x! * (half.long - swing), 0, z! * (half.wide - swing)).applyMatrix4(place)) };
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

  it.each(['street-a', 'street-b', 'roundabout', 'floor-street'] as const)('nobody comes nearer than a metre to the eye of "%s"', (id) => {
    const eyes = [false, true].map((portrait) => presetPose(id, portrait).eye).map(([x, y, z]) => new Vector3(x, y - GROUND_Y, z));
    const near = TIMES.flatMap((t) => at(t).filter(({ half, high, own }) => eyes.some((eye) => {
      const { x, y, z } = eye.clone().applyMatrix4(own);
      return Math.abs(x) < half.long + 1 && y < high + 1 && Math.abs(z) < half.wide + 1;
    })).map(({ name }) => name));
    expect(near).toEqual([]);
  });

  it('everybody drives evenly and forwards: no jump from one frame to the next, and a bus slows down before it stands', () => {
    const step = 1 / 60;
    for (const [mesh, usual] of [[cars, 11.8], [buses, 9.3]] as const) {
      const places = mesh.instanceMatrix.array;
      const last = Array.from({ length: mesh.count }, () => ({ x: NaN, z: NaN, speed: NaN }));
      let [fastest, slowest, jump, ahead] = [0, Infinity, 0, 1];
      for (let t = 0; t < 125; t += step) {
        update('12:00:00', t);
        last.forEach((was, i) => {
          const [fx, fz, x, z] = [0, 2, 12, 14].map((k) => places[i * 16 + k]!) as [number, number, number, number];
          const [dx, dz] = [x - was.x, z - was.z];
          // At the ends of a lane, far off, they come in and go out.
          const speed = Math.hypot(fx, fz) > 0.999 ? Math.hypot(dx, dz) / step : NaN;
          if (speed > 0) [fastest, slowest] = [Math.max(fastest, speed), Math.min(slowest, speed)];
          if (Math.abs(speed - was.speed) > jump) jump = Math.abs(speed - was.speed);
          if (speed > 1) ahead = Math.min(ahead, (dx * fx + dz * fz) / (speed * step));
          Object.assign(was, { x, z, speed });
        });
      }
      expect(fastest, mesh.name).toBeLessThan(usual);
      if (mesh === cars) expect(slowest).toBeGreaterThan(9.7);
      expect(jump, `${mesh.name}, metres a second`).toBeLessThan(0.3);
      expect(ahead, mesh.name).toBeGreaterThan(0.99);
    }
  });

  it('keeps to the left', () => {
    const [before, after] = [at(10), at(10.5)];
    before.forEach((vehicle, i) => {
      const { x, z } = vehicle.corners[0]!;
      const moved = after[i]!.corners[0]!.x - x;
      // In the ring and at the ends of the lanes the way is another one, and a bus may stand.
      if (x > ROAD.x[0] && x < ROAD.x[1] && moved !== 0) expect(Math.sign(moved), vehicle.name).toBe(-Math.sign(z));
    });
  });

  it('buses stand at the bus station for ten seconds, one after the other', () => {
    const step = 0.25;
    const places = Array.from({ length: 1200 }, (_, i) => {
      update('12:00:00', i * step);
      return Array.from({ length: buses.count }, (_, k) => {
        const place = new Matrix4();
        buses.getMatrixAt(k, place);
        return new Vector3().setFromMatrixPosition(place);
      });
    });
    for (const lane of [[0, 1, 2], [3, 4, 5]]) {
      const stops = lane.flatMap((k) => {
        const still = places.map((now, i) => i > 0 && now[k]!.distanceTo(places[i - 1]![k]!) < 1e-4);
        const starts = still.flatMap((is, i) => (is && !still[i - 1] ? [i] : []));
        // Only those that end while we look.
        return starts.flatMap((from) => {
          const to = still.indexOf(false, from);
          return to < 0 || from < 2 ? [] : [{ from: from * step, seconds: (to - from) * step, at: places[from]![k]! }];
        });
      }).sort((a, b) => a.from - b.from);
      expect(stops.length).toBeGreaterThan(3);
      for (const { seconds, at: { x } } of stops) {
        expect(Math.abs(seconds - STOP_S), `${seconds} s`).toBeLessThan(0.6);
        expect(ARCHES.slice(0, 3).some(([from, to]) => x - BUS.long > from && x + BUS.long < to), `behind an arch, ${x}`).toBe(true);
      }
      expect(new Set(stops.map(({ at: { x } }) => Math.round(x))).size).toBe(1);
      stops.slice(1).forEach(({ from }, i) => expect(from - stops[i]!.from, 'the next one comes after it has left').toBeGreaterThan(STOP_S * 2));
    }
  });

  it.each([[cars, CAR], [buses, BUS]] as const)('%#: has a soft dark patch under it, and nothing else reaches out of its size', (mesh, half) => {
    const { position, color } = mesh.geometry.attributes;
    const corners = Array.from({ length: position!.count }, (_, i) => ({ x: Math.abs(position!.getX(i)), y: position!.getY(i), z: Math.abs(position!.getZ(i)), shade: color!.getW(i) === 1 + SHINE.shade }));
    const under = corners.filter(({ shade }) => shade);
    expect(under).toHaveLength(4);
    for (const { x, y, z } of under) expect([x > half.long, x < half.long + 0.8, y > 0, y < 0.03, z > half.wide, z < half.wide + 0.8]).toEqual([true, true, true, true, true, true]);
    const body = corners.filter(({ shade }) => !shade);
    expect(Math.max(...body.map(({ x }) => x))).toBeCloseTo(half.long, 1);
    expect(Math.max(...body.map(({ z }) => z))).toBeCloseTo(half.wide, 1);
    expect(Math.min(...body.map(({ y }) => y)), 'stands on the road').toBeCloseTo(0);
  });

  it('is drawn after the road, which its patch darkens, and after nothing that lies over it', () => {
    for (const mesh of [cars, buses]) expect([mesh.renderOrder > ROAD_ORDER, mesh.renderOrder < -0.3]).toEqual([true, true]);
  });

  it('is not there where people ask for less motion', () => {
    update('12:00:00', null);
    expect([cars.visible, buses.visible]).toEqual([false, false]);
    update('12:00:01', 7);
    expect([cars.visible, buses.visible]).toEqual([true, true]);
  });

  it('costs two draws and few triangles', () => {
    const drawn = [cars, buses].map((mesh) => (mesh.geometry.index!.count / 3) * mesh.count);
    expect(drawn[0]! + drawn[1]!).toBeLessThan(20_000);
  });
});
