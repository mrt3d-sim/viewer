import { InstancedMesh, Matrix4, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { presetPose } from '../camera/presets';
import { GROUND_Y } from '../scene/Ground';
import street from './street.json';
import { ARCHES } from './busStation';
import { PUFFS, type Exhaust } from './exhaust';
import { createStreetObjects } from './streetObjects';
import { onRoad } from './testRoad';
import { trail } from './testSmoke';
import { ROAD } from './thamrin';
import { BUS, CAR, STOP_S } from './traffic';
import { ROAD_ORDER } from './worldGeometry';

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

  it.each([[cars, CAR], [buses, BUS]] as const)('%#: stands on the road, and nothing reaches out of its size', (mesh, half) => {
    const { position } = mesh.geometry.attributes;
    const corners = Array.from({ length: position!.count }, (_, i) => new Vector3().fromBufferAttribute(position!, i));
    expect(Math.max(...corners.map(({ x }) => Math.abs(x)))).toBeCloseTo(half.long, 1);
    expect(Math.max(...corners.map(({ z }) => Math.abs(z)))).toBeCloseTo(half.wide, 1);
    expect(Math.min(...corners.map(({ y }) => y))).toBeCloseTo(0);
  });

  it('each one throws its own shadow, after the road, which that darkens, and before what stands on it', () => {
    update('12:00:00', 7);
    const shades = group.getObjectByName('traffic-shades') as InstancedMesh;
    // With half its length at the end: that of a car is not that of a bus.
    const there = [cars, buses].flatMap((mesh) => Array.from({ length: mesh.count }, (_, i) => [...mesh.instanceMatrix.array.slice(i * 16, i * 16 + 16), mesh === cars ? 2.1 : 6])).filter(([a, , c]) => Math.hypot(a!, c!) > 0);
    const shaded = Array.from({ length: shades.count }, (_, i) => [...shades.instanceMatrix.array.slice(i * 16, i * 16 + 16), shades.geometry.getAttribute('low').getY(i)]);
    const sorted = (list: number[][]): string[] => list.map((place) => place.map((v) => v.toFixed(3)).join()).sort();
    expect(sorted(shaded)).toEqual(sorted(there));
    expect(shaded.length).toBeGreaterThan(30);
    for (const mesh of [cars, buses]) expect([shades.renderOrder > ROAD_ORDER, mesh.renderOrder > shades.renderOrder, mesh.renderOrder < -0.3]).toEqual([true, true, true]);
  });

  const smokes = ['cars-smoke', 'buses-smoke'].map((name) => group.getObjectByName(name) as Exhaust['mesh']) as [Exhaust['mesh'], Exhaust['mesh']];

  it('half of the cars and most of the buses leave smoke from their own pipe back to where they were', () => {
    update('12:00:00', 60, true, true);
    // Of the pipe: metres to the right. A puff is born every 0.12 and 0.19 seconds.
    for (const [mesh, smoke, half, right, life, least] of [[cars, smokes[0], CAR, 0.42, 1.7, 10], [buses, smokes[1], BUS, -0.8, 2.6, 3]] as const) {
      expect([smoke.visible, smoke.geometry.instanceCount, smoke.material.uniforms['now']!.value]).toEqual([true, mesh.count * PUFFS, 60]);
      const own = new Matrix4();
      const smoking = Array.from({ length: mesh.count }, (_, i) => i).flatMap((i) => {
        mesh.getMatrixAt(i, own);
        const puffs = trail(smoke, i, 60, life);
        // Those at the end of the road are not whole yet.
        return own.getMaxScaleOnAxis() > 0.99 && puffs.length ? { name: `${mesh.name} ${i}`, places: puffs.map(({ x, y, z }) => new Vector3(x, y, z).applyMatrix4(own.clone().invert())) } : [];
      });
      expect(smoking.length).toBeGreaterThanOrEqual(least);
      for (const { name, places: [newest] } of smoking) {
        expect(newest!.x, name).toBeLessThan(-half.long);
        expect(newest!.x, name).toBeGreaterThan(-half.long - 2.4);
        expect(Math.abs(newest!.z - right), name).toBeLessThan(0.2);
      }
      const long = smoking.filter(({ places }) => places.at(-1)!.length() > half.long + 10);
      expect(long.length, 'who drives leaves it behind').toBeGreaterThan(smoking.length / 2);
    }
  });

  it('is not there where people ask for less motion', () => {
    update('12:00:00', null);
    expect([cars, buses, ...smokes].map(({ visible }) => visible)).toEqual([false, false, false, false]);
    update('12:00:01', 7);
    expect([cars, buses, ...smokes].map(({ visible }) => visible)).toEqual([true, true, true, true]);
  });

  describe('when the road is closed to cars', () => {
    const sizes = (mesh: InstancedMesh): number[] => Array.from({ length: mesh.count }, (_, i) => Math.hypot(mesh.instanceMatrix.array[i * 16]!, mesh.instanceMatrix.array[i * 16 + 2]!));
    const step = 1 / 4;
    /** The biggest one that was there in one look and not in the next, or the other way round. */
    const drive = (open: boolean, from: number, until: number): { gone: number; left: number } => {
      let [gone, last] = [0, sizes(cars)];
      for (let t = from; t < until; t += step) {
        update('05:30:00', t, open);
        const now = sizes(cars);
        now.forEach((size, i) => {
          if ((size === 0) !== (last[i] === 0)) gone = Math.max(gone, size, last[i]!);
        });
        last = now;
      }
      return { gone, left: last.filter((size) => size > 0).length };
    };

    it('those on the road drive out, and later they come in as they went: at the ends, small and far off', () => {
      expect(update('05:29:59', 50, true, true)).toBe(true);
      const out = drive(false, 50, 170);
      expect(out.left).toBe(0);
      expect(out.gone, 'size of the biggest that went').toBeLessThan(0.2);
      expect(update('05:32:00', 170, false)).toBe(false);
      expect(cars.visible).toBe(false);
      expect(sizes(buses).filter((size) => size > 0.99).length, 'the buses go on').toBeGreaterThan(3);
      const back = drive(true, 170, 290);
      expect(back.left).toBeGreaterThan(28);
      expect(back.gone, 'size of the biggest that came').toBeLessThan(0.2);
    });

    it('after a jump of the clock it is empty at once, and full again at once', () => {
      update('05:00:00', 300, true, true);
      expect(update('07:00:00', 300.02, false, true)).toBe(false);
      expect(sizes(cars).every((size) => size === 0)).toBe(true);
      expect(smokes.map(({ visible }) => visible), 'no smoke of cars that are gone').toEqual([false, true]);
      expect(update('11:00:00', 300.04, true, true)).toBe(true);
      expect(sizes(cars).filter((size) => size > 0.99).length).toBeGreaterThan(25);
    });
  });

  it('costs two draws and few triangles', () => {
    const drawn = [cars, buses].map((mesh) => (mesh.geometry.index!.count / 3) * mesh.count);
    expect(drawn[0]! + drawn[1]!).toBeLessThan(20_000);
  });
});
