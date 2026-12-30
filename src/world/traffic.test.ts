import { Color, Vector3, type BufferAttribute, type BufferGeometry, type InstancedMesh, type Material, type Mesh, type ShaderMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { presetPose } from '../camera/presets';
import { GROUND_Y } from '../scene/Ground';
import { ARCHES } from './busStation';
import { moment, type Moment } from './drive';
import { PUFFS, type Exhaust } from './exhaust';
import { SKIN } from './figures';
import { BAYS, heightAt } from './forecourts';
import { above } from './testFigures';
import { onRoad } from './testRoad';
import { trail } from './testSmoke';
import { MEASURES, vehicleFile, widest } from './testVehicles';
import { ROAD } from './thamrin';
import { drivers, parked, STOP_S, traffic, type Driver, type Traffic } from './traffic';
import { EXTRA, KINDS, type Kind } from './vehicles';
import { ROAD_ORDER } from './worldGeometry';

const at_once = async (): Promise<void> => {};
const make = (light = false): Promise<Traffic> => traffic([vehicleFile(), vehicleFile()], { value: 0 }, light, at_once);
const made = await make();
const { everybody, group } = made;
const camera = above();
const named = <T extends object>(name: string): T => group.getObjectByName(name) as unknown as T;

type Box = readonly [x0: number, x1: number, z0: number, z1: number];
/** From above, in its own frame: the body, and what is as wide as its mirrors. A scooter leans to its side with its rider. */
function boxes(kind: Kind, lean = 0): Box[] {
  const { size: [long, wide], body: [length, narrow] } = MEASURES[kind];
  const { x: [x0, x1] } = widest(kind);
  const back = kind === 'scooter' ? -0.95 : -long / 2;
  const [left, right] = kind === 'scooter' ? [Math.min(0, 1.1 * Math.sin(lean)), Math.max(0, 1.1 * Math.sin(lean))] : [0, 0];
  return [[back, back + length, left - narrow / 2, right + narrow / 2], [x0, x1, left - wide / 2, right + wide / 2]];
}
const placed = ({ x, z, dx, dz }: Moment, a: number, b: number): [number, number] => [x + dx * a - dz * b, z + dz * a + dx * b];
const own = ({ x, z, dx, dz }: Moment, px: number, pz: number): [number, number] => [(px - x) * dx + (pz - z) * dz, (pz - z) * dx - (px - x) * dz];
const corners = (now: Moment, [x0, x1, z0, z1]: Box): [number, number][] => ([[x1, z0], [x1, z1], [x0, z1], [x0, z0]] as const).map(([a, b]) => placed(now, a, b));

/** Those who are whole at a second, each with a copy of where it is. */
function at(seconds: number): (Driver & { name: string })[] {
  made.move(seconds, camera);
  return everybody.flatMap((one, i) => (one.size > 0.99 ? { ...one, now: { ...one.now }, name: `${one.kind} ${i} at ${seconds} s` } : []));
}
/** Long enough for each to come where the next one began. */
const TIMES = Array.from({ length: 220 }, (_, i) => i / 2);

describe('the traffic', () => {
  it('stays on the roads, each kind in its lanes', () => {
    // In a bend the corners of a long bus swing this far over the edge of its lane.
    const swing = 0.3;
    const off = TIMES.flatMap((t) =>
      at(t).flatMap(({ name, kind, now }) => {
        const [x0, x1, z0, z1] = boxes(kind)[0]!;
        const within = kind === 'bus' ? swing : 0;
        return corners(now, [x0 + within, x1 - within, z0 + within, z1 - within]).filter(([x, z]) => !onRoad(x, z, kind === 'bus')).map(([x, z]) => `${name}: ${x.toFixed(1)} ${z.toFixed(1)}`);
      }),
    );
    expect(off).toEqual([]);
  });

  it('everybody has room beside every other, mirrors included, wherever the two are on their lines', () => {
    const cars = KINDS.filter((kind) => kind !== 'bus' && kind !== 'scooter');
    for (const kind of cars) for (const [one, most] of [[MEASURES[kind].size, MEASURES.suv.size], [MEASURES[kind].body, MEASURES.suv.body]] as const) expect([one[0] <= most[0], one[1] <= most[1]], `the SUV stands for every car: ${kind}`).toEqual([true, true]);
    type Way = { now: Moment; all: Box[]; ends: [number, number][] }[];
    /** All places on a line, with the corners of whoever is there. */
    const ways = [...new Set(everybody.map(({ drive }) => drive))].map((drive): Way => {
      const { kind } = everybody.find((one) => one.drive === drive)!;
      const way: Way = [];
      for (let t = 0; t < drive.takes; t += 0.02) {
        const now = drive.at(t, moment());
        if (now.gone < (way.at(-1)?.now.gone ?? -1) + 0.4) continue;
        const all = boxes(kind === 'bus' || kind === 'scooter' ? kind : 'suv', now.lean);
        way.push({ now, all, ends: all.flatMap((box) => corners(now, box)) });
      }
      return way;
    });
    /** Whether one is nearer than this to the other. */
    const ROOM_M = 0.15;
    const over = (ends: [number, number][], now: Moment, all: Box[]): boolean =>
      ends.some(([x, z]) => {
        const [u, v] = own(now, x, z);
        return all.some(([x0, x1, z0, z1]) => u > x0 - ROOM_M && u < x1 + ROOM_M && v > z0 - ROOM_M && v < z1 + ROOM_M);
      });
    const touching = new Set<string>();
    for (const side of [0, 5]) {
      const [bus, inner, outer, between, kerb] = ways.slice(side, side + 5) as [Way, Way, Way, Way, Way];
      for (const [name, a, b] of [['a bus and a car', bus, inner], ['a car and a scooter on its left', inner, between], ['a scooter and a car on its left', between, outer], ['a car and a scooter at the kerb', outer, kerb], ['two cars', inner, outer]] as const) {
        for (const p of a) for (const q of b) {
          if (Math.abs(p.now.x - q.now.x) > 9 || Math.abs(p.now.z - q.now.z) > 9) continue;
          if (over(p.ends, q.now, q.all) || over(q.ends, p.now, p.all)) touching.add(`${name} at ${p.now.x.toFixed(0)}`);
        }
      }
    }
    expect([...touching]).toEqual([]);
  });

  it('on one line they keep their distance', () => {
    const near = TIMES.flatMap((t) => {
      const all = at(t);
      return all.flatMap((a) => all.filter((b) => a !== b && a.drive === b.drive && Math.hypot(a.now.x - b.now.x, a.now.z - b.now.z) < (MEASURES[a.kind].size[0] + MEASURES[b.kind].size[0]) / 2 + 2).map((b) => `${a.name}: ${b.name}`));
    });
    expect(near).toEqual([]);
  });

  it.each(['street-a', 'street-b', 'roundabout', 'floor-street'] as const)('nobody comes nearer than a metre to the eye of "%s"', (id) => {
    const eyes = [false, true].map((portrait) => presetPose(id, portrait).eye).map(([x, y, z]) => [x, y - GROUND_Y, z] as const);
    const near = TIMES.flatMap((t) => at(t).filter(({ kind, now }) => eyes.some(([x, y, z]) => {
      const [u, v] = own(now, x, z);
      const { size: [long, wide, high] } = MEASURES[kind];
      return Math.abs(u) < long / 2 + 1 && y - now.y < Math.max(high, 1.8) + 1 && Math.abs(v) < wide / 2 + 1;
    })).map(({ name }) => name));
    expect(near).toEqual([]);
  });

  it('keeps to the left', () => {
    for (const { name, now: { x, z, dx } } of at(10)) if (x > ROAD.x[0] && x < ROAD.x[1]) expect(Math.sign(dx), name).toBe(-Math.sign(z));
  });

  it('buses stand at the bus station for ten seconds, one after the other, and show where they go', () => {
    const buses = everybody.filter(({ kind }) => kind === 'bus');
    expect(buses.map(({ extra, now: { z } }) => [Math.sign(z), extra])).toEqual([[-1, EXTRA.kota], [-1, EXTRA.kota], [-1, EXTRA.kota], [1, EXTRA.blokM], [1, EXTRA.blokM], [1, EXTRA.blokM]]);
    const step = 0.25;
    const looks = Array.from({ length: 1600 }, (_, i) => {
      made.move(i * step, camera);
      return buses.map(({ now: { x, speed } }) => ({ x, still: speed < 0.01 }));
    });
    for (const line of [[0, 1, 2], [3, 4, 5]]) {
      const stops = line.flatMap((k) => looks.flatMap((now, i) => {
        // Only those that begin and end while we look.
        const to = looks.findIndex((then, n) => n > i && !then[k]!.still);
        return now[k]!.still && i > 0 && !looks[i - 1]![k]!.still && to > 0 ? [{ from: i * step, seconds: (to - i) * step, x: now[k]!.x }] : [];
      })).sort((a, b) => a.from - b.from);
      expect(stops.length).toBeGreaterThan(3);
      const half = MEASURES.bus.size[0] / 2;
      for (const { seconds, x } of stops) {
        expect(Math.abs(seconds - STOP_S), `${seconds} s`).toBeLessThan(0.6);
        expect(ARCHES.slice(0, 3).some(([from, to]) => x - half > from && x + half < to), `behind an arch, ${x}`).toBe(true);
      }
      expect(new Set(stops.map(({ x }) => Math.round(x))).size).toBe(1);
      stops.slice(1).forEach(({ from }, i) => expect(from - stops[i]!.from, 'the next one comes after it has left').toBeGreaterThan(STOP_S * 2));
    }
  });

  it('is mostly family vans, with some of every other kind, among them taxis; a third of the scooters has a box, and a phone has fewer of them', async () => {
    const of = (list: readonly Driver[], kind: Kind, extra?: number): number => list.filter((one) => one.kind === kind && (extra === undefined || one.extra === extra)).length;
    const cars = everybody.length - of(everybody, 'bus') - of(everybody, 'scooter');
    expect([cars, of(everybody, 'van'), of(everybody, 'sedan', EXTRA.taxi), of(everybody, 'bus'), of(everybody, 'scooter')]).toEqual([32, 12, 4, 6, 32]);
    for (const kind of ['hatch', 'suv', 'sedan', 'delivery'] as const) expect(of(everybody, kind), kind).toBeGreaterThanOrEqual(4);
    expect(Math.abs(of(everybody, 'scooter', EXTRA.box) / 32 - 1 / 3)).toBeLessThan(0.1);
    expect(of(await drivers(true, at_once), 'scooter')).toBe(20);
  });
});

describe('the drawing of the traffic', () => {
  it('draws each one once, with its shadow, after the road, which that darkens', () => {
    made.move(7, camera);
    const there = everybody.filter(({ size }) => size > 0).length + made.parked.length;
    const meshes = (group.children[0]!.children as InstancedMesh[]);
    const levels = meshes.filter(({ name }) => name === '').flatMap(({ children }) => children as InstancedMesh[]).filter(({ name }) => name.startsWith('drive-'));
    const [riders, vehicles] = [true, false].map((rides) => levels.filter(({ name }) => name.startsWith('drive-rider-') === rides)) as [InstancedMesh[], InstancedMesh[]];
    const count = (list: InstancedMesh[]): number => list.reduce((sum, mesh) => sum + mesh.count, 0);
    expect(there).toBeGreaterThan(60 + made.parked.length);
    expect([count(vehicles), count(riders)]).toEqual([there, everybody.filter(({ size, rider }) => size > 0 && rider).length]);
    const shades = named<InstancedMesh>('traffic-shades');
    expect(shades.count).toBe(there);
    for (const mesh of levels) expect([shades.renderOrder > ROAD_ORDER, mesh.renderOrder > shades.renderOrder, mesh.renderOrder < -0.3]).toEqual([true, true, true]);
  });

  it('on each scooter sits somebody in a helmet, in clothes that are no operator\'s and not like skin, some of them women', () => {
    const riders = everybody.flatMap(({ kind, rider }) => (rider ? [{ kind, ...rider }] : []));
    expect([riders.length, new Set(riders.map(({ kind }) => kind)), riders.filter(({ who }) => who === 'rider-woman').length]).toEqual([32, new Set(['scooter']), expect.closeTo(10, -1)]);
    const inEyes = (color: Color): Vector3 => new Vector3().setFromColor(color.clone().convertLinearToSRGB());
    for (const { jacket, trousers } of riders) {
      for (const cloth of [jacket, new Color(trousers)]) expect(inEyes(cloth).distanceTo(inEyes(new Color(SKIN))), cloth.getHexString()).toBeGreaterThan(0.2);
      const { s, h } = jacket.getHSL({ h: 0, s: 0, l: 0 });
      expect(s < 0.25 || h > 0.5 || h < 0.03, jacket.getHexString()).toBe(true);
    }
    expect(new Set(riders.map(({ helmet }) => helmet)).size).toBe(3);
  });

  const SMOKES = [['car', 8], ['bus', 3], ['scooter', 8]] as const;
  const smoke = (name: string): Exhaust['mesh'] => named(`${name}-smoke`);
  const ofKind = (name: string): Driver[] => everybody.filter(({ kind }) => (kind === 'bus' || kind === 'scooter' ? kind : 'car') === name);

  it.each(SMOKES)('smoke hangs behind about a third of the cars and scooters and most of the buses, from their own pipe back to where they were: %s', (name, least) => {
    made.move(60, camera, true, true);
    const mesh = smoke(name);
    expect([mesh.visible, mesh.geometry.instanceCount, mesh.material.uniforms['now']!.value]).toEqual([true, ofKind(name).length * PUFFS, 60]);
    const smoking = ofKind(name).flatMap(({ kind, now, size }, i) => {
      const puffs = trail(mesh, i, 60);
      return size > 0.99 && puffs.length ? { kind, now, puffs: puffs.map(({ x, z }) => own(now, x, z)) } : [];
    });
    expect(smoking.length).toBeGreaterThanOrEqual(least);
    if (name !== 'bus') expect(smoking.length).toBeLessThanOrEqual(ofKind(name).length / 2);
    for (const { kind, puffs: [newest] } of smoking) {
      const [ahead, , right] = MEASURES[kind].pipe;
      expect(newest![0], kind).toBeLessThan(ahead + 0.01);
      expect(newest![0], kind).toBeGreaterThan(ahead - 2.4);
      expect(Math.abs(newest![1] - right), kind).toBeLessThan(0.25);
    }
    expect(smoking.filter(({ puffs }) => Math.hypot(...puffs.at(-1)!) > 10).length, 'who drives leaves it behind').toBeGreaterThan(smoking.length / 2);
  });

  it('at night light lies on the road before each of them and hangs round its head lamps; by day it is not drawn', async () => {
    const night = { value: 0 };
    const other = await traffic([vehicleFile(), vehicleFile()], night, false, at_once);
    const lights = other.group.getObjectByName('traffic-lights') as InstancedMesh;
    const spots = lights.geometry.getAttribute('spot') as BufferAttribute;
    other.move(7, camera);
    expect([lights.visible, spots.version]).toEqual([false, 0]);
    night.value = 2.4;
    other.move(7, camera);
    expect([lights.visible, spots.version]).toEqual([true, 1]);
    expect(spots.count).toBe(other.everybody.length * 3);
    other.everybody.forEach(({ kind, now, size }, i) => {
      const [pool, ...haze] = [0, 1, 2].map((k) => ({ at: own(now, spots.getX(3 * i + k), spots.getZ(3 * i + k)), up: spots.getY(3 * i + k) - now.y, radius: spots.getW(3 * i + k) }));
      if (size === 0) return expect([pool, ...haze].map((one) => Math.abs(one!.radius)), 'who is not there has none').toEqual([0, 0, 0]);
      if (size < 1) return;
      const nose = MEASURES[kind].size[0] / 2;
      // Lamps shine forward: from behind there is no haze to see.
      const [front, aside] = own(now, camera.position.x, camera.position.z);
      expect(pool!.radius, 'below zero: it lies on the ground').toBeLessThan(-3);
      expect([pool!.at[0] > nose, pool!.at[0] < nose - pool!.radius, Math.abs(pool!.at[1]) < 0.01, Math.abs(pool!.up) < 0.3], kind).toEqual([true, true, true, true]);
      haze.forEach(({ at: [ahead, right], up, radius }, k) => expect([ahead > 0.6, ahead < nose + 0.1, up > 0.5, up < 1.1, right * (2 * k - 1) >= 0, radius > 0], `${kind} ${k}`).toEqual([...Array<boolean>(5).fill(true), (kind !== 'scooter' || k === 0) && (front - ahead) / Math.hypot(front - ahead, aside) > -0.1]));
    });
    other.move(null, camera);
    expect(lights.visible, 'with less motion nobody drives, and no light goes alone').toBe(false);
    other.dispose();
  });

  it('in the bays of the forecourts stand cars, each between its lines with nobody at the wheel; a phone has some of them', () => {
    const [all, some] = [parked(false), parked(true)];
    expect([all.length > 0.35 * BAYS.length, all.length < 0.55 * BAYS.length, some.length < 0.6 * all.length]).toEqual([true, true, true]);
    expect(some.every((one) => all.some((other) => JSON.stringify(other) === JSON.stringify(one)))).toBe(true);
    const bays = all.map(({ kind, extra, parked, now }) => {
      expect([kind === 'bus' || kind === 'scooter', extra === EXTRA.taxi, parked, now.speed, now.y]).toEqual([false, false, true, 0, heightAt(now.x, now.z)]);
      const bay = BAYS.findIndex(([x, z]) => Math.hypot(now.x - x, now.z - z) < 0.6);
      const [x, z, turn] = BAYS[bay]!;
      // Its lines are 2.5 m apart and 4.8 m long.
      const [half, long] = turn % 180 ? [1.25, 2.6] : [2.6, 1.25];
      for (const [cx, cz] of boxes(kind).flatMap((box) => corners(now, box))) expect([Math.abs(cx - x) < half, Math.abs(cz - z) < long], `${kind} in bay ${bay}`).toEqual([true, true]);
      return bay;
    });
    expect(new Set(bays).size).toBe(all.length);
    const backwards = all.filter(({ now }, i) => Math.cos((BAYS[bays[i]!]![2] * Math.PI) / 180) * now.dx + Math.sin((BAYS[bays[i]!]![2] * Math.PI) / 180) * now.dz < 0).length;
    expect(backwards / all.length, 'some have come in backwards').toBeCloseTo(0.5, 0);
  });

  it('is not there where people ask for less motion, but for who stands parked', () => {
    const shades = named<InstancedMesh>('traffic-shades');
    const drawn = (): number => shades.count;
    made.move(7, camera);
    expect(drawn()).toBeGreaterThan(made.parked.length + 60);
    const sent = shades.instanceMatrix.version;
    expect(made.move(null, camera)).toBe(false);
    expect(shades.instanceMatrix.version, 'and the graphics chip hears of it').toBe(sent + 1);
    expect([everybody.every(({ size }) => size === 0), drawn()]).toEqual([true, made.parked.length]);
    expect(['traffic-lights', 'car-smoke', 'bus-smoke', 'scooter-smoke'].map((name) => named<InstancedMesh>(name).visible)).toEqual([false, false, false, false]);
  });

  describe('when the road is closed to cars', () => {
    const cars = everybody.filter(({ kind }) => kind !== 'bus');
    const buses = everybody.filter(({ kind }) => kind === 'bus');
    const step = 1 / 4;
    /** The biggest one that was there in one look and not in the next, or the other way round. */
    const drive = (open: boolean, from: number, until: number): { gone: number; left: number } => {
      let [gone, last] = [0, cars.map(({ size }) => size)];
      for (let t = from; t < until; t += step) {
        made.move(t, camera, open);
        cars.forEach(({ size }, i) => {
          if ((size === 0) !== (last[i] === 0)) gone = Math.max(gone, size, last[i]!);
        });
        last = cars.map(({ size }) => size);
      }
      return { gone, left: last.filter((size) => size > 0).length };
    };

    it('those on the road drive out, and later they come in as they went: at the ends, small and far off', () => {
      expect(made.move(50, camera, true, true)).toBe(true);
      const out = drive(false, 50, 170);
      expect(out.left).toBe(0);
      expect(out.gone, 'size of the biggest that went').toBeLessThan(0.2);
      expect(made.move(170, camera, false)).toBe(false);
      expect(buses.filter(({ size }) => size > 0.99).length, 'the buses go on').toBeGreaterThan(3);
      const back = drive(true, 170, 290);
      expect(back.left).toBeGreaterThan(58);
      expect(back.gone, 'size of the biggest that came').toBeLessThan(0.2);
    });

    it('after a jump of the clock it is empty at once, and full again at once', () => {
      made.move(300, camera, true, true);
      expect(made.move(300.02, camera, false, true)).toBe(false);
      expect(cars.every(({ size }) => size === 0)).toBe(true);
      expect(['car', 'bus', 'scooter'].map((name) => smoke(name).visible), 'no smoke of those who are gone').toEqual([false, true, false]);
      expect(made.move(300.04, camera, true, true)).toBe(true);
      expect(cars.filter(({ size }) => size > 0.99).length).toBeGreaterThan(52);
    });
  });

  it('comes in with one opacity, takes no part in picking, and sends to the graphics chip only what it uses', async () => {
    const other = await make(true);
    other.setOpacity(0.25);
    const meshes = other.group.getObjectsByProperty('isMesh', true) as InstancedMesh<InstancedMesh['geometry'], Material>[];
    const opacity = (material: Material): number => ((material as ShaderMaterial).uniforms?.['opacity']?.value as number | undefined) ?? material.opacity;
    expect(new Set(meshes.map(({ material }) => opacity(material)))).toEqual(new Set([0.25]));
    for (const mesh of meshes) expect(mesh.raycast.length, mesh.name).toBe(0);
    other.move(20, camera);
    for (const { visible, count, instanceMatrix } of meshes.filter((mesh) => mesh.isInstancedMesh)) expect([visible, visible ? instanceMatrix.updateRanges : []]).toEqual([count > 0, count > 0 ? [{ start: 0, count: count * 16 }] : []]);
    const finest = other.finest(vehicleFile());
    other.show(finest);
    expect(new Set((finest.group.children as InstancedMesh[]).map(({ material }) => (material as Material).opacity)), 'who comes later comes as the others are').toEqual(new Set([0.25]));
    const kept = new Map<object, string>();
    for (const { name, geometry, material } of other.group.getObjectsByProperty('isMesh', true) as Mesh<BufferGeometry, Material>[]) {
      for (const one of [geometry, material]) {
        kept.set(one, `${name} ${one.type}`);
        one.addEventListener('dispose', () => kept.delete(one));
      }
    }
    expect(kept.size).toBeGreaterThan(30);
    finest.dispose();
    other.dispose();
    expect([...kept.values()], 'what stays on the graphics chip').toEqual([]);
  });
});
