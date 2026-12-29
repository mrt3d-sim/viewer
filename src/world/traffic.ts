import { Color, DynamicDrawUsage, Group, InstancedMesh, type Camera, type InstancedBufferAttribute, type IUniform, type Material, type Object3D } from 'three';
import type { CrowdId } from '../assets/manifest';
import { mulberry32 } from '../crowd/mulberry32';
import { meshPart } from '../scene/meshPart';
import { PeopleShades, sendUsed } from '../scene/thrown';
import { comeIn, nextFrame } from '../scene/warmUp';
import { ARCHES } from './busStation';
import { Drive, moment, type Manner, type Moment } from './drive';
import { Exhaust, type Smoke } from './exhaust';
import { Bodies, canWalk, endsOf, HELMETS, LOOKS, type Dress } from './figures';
import { headAt, poseRow, riding } from './gait';
import { glows, POOL_LIFT, type Glow } from './glow';
import { lane, type Across } from './lanes';
import { helmet } from './rides';
import { solidMaterial } from './solid';
import { Turns } from './turns';
import { EXTRA, Fleet, KINDS, placeOf, type AllMeasures, type Kind, type Level } from './vehicles';

/** How everybody drives, by eye (`assumption`): cars, buses and scooters. */
const CAR: Omit<Manner, 'speed'> = { brakes: 1.7, gains: 1.1, side: 1.9, rear: 1.32, axles: 2.7, lean: 0.014, dip: 0.009 };
const BUS: Manner = { speed: 9, brakes: 1.1, gains: 0.9, side: 1.2, rear: 2.55, axles: 5.95, lean: 0.012, dip: 0.007 };
const SCOOTER: Omit<Manner, 'speed'> = { brakes: 1.8, gains: 1.6, side: 1.5, rear: 0.48, axles: 1.27, lean: -0.1, dip: 0 };
/** A bus stands so many seconds at the bus station. */
export const STOP_S = 10;

/** Their smoke: about half of the cars have some, and most of the buses, whose is thicker and darker, and of the scooters. */
const SMOKES = {
  car: { share: 0.5, thick: 0.6, pale: 0.6, life: 1.7 },
  bus: { share: 0.8, thick: 0.95, pale: 0.2, life: 2.6 },
  scooter: { share: 0.8, thick: 0.62, pale: 0.6, life: 1.7 },
} as const satisfies Record<string, Smoke>;

/** Their light at night, by eye (`assumption`): a haze round the head lamps on each side, and a pool on the road so far before the nose. `night` goes up to 2.4. */
const [HAZE, POOL] = [{ radius: 0.5, power: 0.3 }, { radius: 4.4, power: 0.11 }] as const;
const POOL_AHEAD = 3.6;
const LIGHT = '#FFF3E0';

const colors = (...hex: string[]): Color[] => hex.map((c) => new Color(c));
/** Everyday ones, none of a brand or an operator. */
const TINTS = colors('#E4E4E1', '#E4E4E1', '#A9ADB1', '#6B7075', '#33363A', '#33363A', '#8C8375', '#5B2A2C', '#2F3D52');
const PAINTS = colors('#B5342B', '#2C5A94', '#E0DED8', '#24282D', '#24282D', '#4C7F80', '#8A9097');
const [WHITE, SILVER] = colors('#E4E4E1', '#C4C6C6') as [Color, Color];
/** No green, orange or yellow: those would be an operator's. */
const JACKETS = colors('#343A46', '#565E69', '#713033', '#2F4A73', '#85827A', '#574A44');
const TROUSERS = colors('#272C3A', '#38475C', '#4A3D38', '#1F2023', '#6B6F76', '#7F8076');

interface Who {
  kind: Kind;
  /** Any of the list; else this one. */
  tint?: Color;
  extra?: number;
}
/** One after the other on a lane of cars, on each beginning elsewhere: mostly family vans, as in Jakarta. */
const CARS: readonly Who[] = [{ kind: 'van' }, { kind: 'sedan', tint: WHITE, extra: EXTRA.taxi }, { kind: 'suv' }, { kind: 'van' }, { kind: 'hatch' }, { kind: 'delivery', tint: WHITE }, { kind: 'van' }, { kind: 'sedan' }];
const BUSES = 3;
/** On each of the four lines, on a computer and on a phone. */
const SCOOTERS = [8, 5] as const;
/** Without a backpack and without a long dress. */
const RIDERS = ['crowd-office', 'crowd-woman-casual', 'crowd-elder'] as const satisfies readonly CrowdId[];

const HELMET_TINTS = colors(...HELMETS);

/** Over this many metres one comes in and goes out at the ends of the road, far off. */
const FADE_M = 18;
/** Nearer than this one sees the finer riders; on a phone. */
const NEAR_M = [45, 20] as const;

/** Somebody on the road. */
export interface Driver {
  kind: Kind;
  tint: Color;
  extra: number;
  drive: Drive;
  /** Seconds ahead of the first one on its line. */
  start: number;
  now: Moment;
  /** Of its full size, at the ends of the road less; 0: it is not there. */
  size: number;
  rider?: { figure: number; dress: Dress };
}

export interface Traffic {
  group: Group;
  measures: AllMeasures;
  everybody: readonly Driver[];
  /** Of the file with the finest models, which comes last and never on a phone; `show`: from now on it is drawn, or no longer. */
  finest(root: Object3D): Level;
  show(finest: Level | null): void;
  setOpacity(opacity: number): void;
  /** Everybody drives to where he is `seconds` after the start; null: nobody is there. `open`: cars may come, else those on the road drive out; `atOnce`: the clock has jumped, nobody saw them drive. Whether a car or a scooter is on the road. */
  move(seconds: number | null, camera: Camera, open?: boolean, atOnce?: boolean): boolean;
  dispose(): void;
}

/** Who drives where: all on a line by one table, so nobody ever drives into another. A bus stops behind the arch of the bus station that lies farthest ahead. */
export async function drivers(light: boolean, riders: boolean, next: () => Promise<void> = nextFrame): Promise<Driver[]> {
  const rand = mulberry32(74);
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;
  const out: Driver[] = [];
  /** `spread`: so much of the way to the next one somebody may be ahead of his place in the row. */
  const line = async (side: -1 | 1, at: (across: Across) => number, manner: Manner, spread: number, who: readonly (Who & Pick<Driver, 'rider'>)[]): Promise<void> => {
    await next();
    const drive = new Drive(lane(side, at), manner);
    who.forEach(({ kind, tint, extra = EXTRA.none, rider }, i) => {
      out.push({ kind, tint: tint ?? pick(kind === 'scooter' ? PAINTS : TINTS), extra, drive, start: ((i + rand() * spread) * drive.takes) / who.length, now: moment(), size: 0, ...(rider && { rider }) });
    });
  };
  for (const side of [-1, 1] as const) {
    const [from, to] = side < 0 ? ARCHES[2] : ARCHES[0];
    await line(side, ([bus]) => bus, { ...BUS, stop: [(from + to) / 2, STOP_S] }, 0.3, Array.from({ length: BUSES }, () => ({ kind: 'bus', tint: SILVER, extra: side < 0 ? EXTRA.kota : EXTRA.blokM })));
    for (const [k, speed] of [[1, 11.5], [2, 10]] as const) {
      const first = side + 1 + k;
      await line(side, (across) => across[k], { ...CAR, speed }, 0.6, CARS.map((_, i) => CARS[(i + 3 * first) % CARS.length]!));
    }
    if (!riders) continue;
    const scooters = (): (Who & Pick<Driver, 'rider'>)[] =>
      Array.from({ length: SCOOTERS[light ? 1 : 0] }, (_, i) => ({
        kind: 'scooter',
        extra: i % 3 === 1 ? EXTRA.box : EXTRA.none,
        rider: { figure: [0, 1, 0, 2][i % 4]!, dress: { shirt: pick(JACKETS), style: 0, trousers: pick(TROUSERS), helmet: ([1, 2, 1, 3, 2] as const)[i % 5]! } },
      }));
    // Between the two lanes, and beside the outer one at the kerb.
    await line(side, ([, inner, outer]) => (inner + outer) / 2, { ...SCOOTER, speed: 12.5 }, 0.5, scooters());
    await line(side, ([, , outer]) => outer, { ...SCOOTER, speed: 10.8, right: -1.95 }, 0.5, scooters());
  }
  return out;
}

/**
 * Cars, buses and scooters in the streets: decoration, not data (`assumption`). Everybody's place is a formula of the time, so nothing is kept from frame to frame. `files`: the second and the third size
 * of the models; `figures`: those of the station, who ride: without the parts of their bodies there are no scooters.
 */
export async function traffic(files: readonly [Object3D, Object3D], figures: Record<CrowdId, Object3D[]>, night: IUniform<number>, light: boolean, next: () => Promise<void> = nextFrame): Promise<Traffic> {
  const parts = RIDERS.map((id) => [figures[id][1]!, figures[id][2]!].map(meshPart));
  const everybody = await drivers(light, parts.flat().every(canWalk), next);
  await next();
  const many = Object.fromEntries(KINDS.map((kind) => [kind, everybody.filter((one) => one.kind === kind).length])) as Record<Kind, number>;
  const fleet = new Fleet(files, many, night, light);
  await next();

  const { scooter: seat } = fleet.measures;
  const come: IUniform<number> = { value: 0 };
  const helmets = new InstancedMesh(helmet().geometry(), solidMaterial(night, true), Math.max(1, many.scooter));
  helmets.name = 'helmets';
  helmets.instanceMatrix.setUsage(DynamicDrawUsage);
  helmets.setColorAt(0, WHITE);
  helmets.frustumCulled = false;
  const bodies = many.scooter ? parts.map((lods, i) => lods.map((part) => new Bodies(RIDERS[i]!, part, everybody.filter(({ rider }) => rider?.figure === i).length, come))) : [];
  const poses = bodies.map(([body]) => Float32Array.from(poseRow(riding({ ...body!.joints, ...endsOf(body!.mesh.geometry, body!.joints) }, seat))));
  const heads = bodies.map(([body], i) => {
    const { neck, eyes } = LOOKS[RIDERS[i]!];
    return headAt(body!.joints, neck, eyes[1], poses[i]![8]!);
  });
  const riderShades = new PeopleShades('rider-shades', Math.max(1, many.scooter));
  const lights = glows(everybody.flatMap(() => [POOL, HAZE, HAZE].map((one): Glow => ({ ...one, at: [0, 0, 0], pool: one === POOL, color: LIGHT }))));
  lights.name = 'traffic-lights';
  lights.renderOrder = 0.1;
  lights.raycast = () => {};
  lights.material.uniforms['night'] = night;
  const spots = lights.geometry.getAttribute('spot') as InstancedBufferAttribute;
  spots.setUsage(DynamicDrawUsage);
  const shine = ({ kind, now: { x, y, z, dx, dz, slope }, size }: Driver, i: number): void => {
    const put = (k: number, ahead: number, up: number, right: number, radius: number): void => void spots.setXYZW(3 * i + k, x + dx * ahead - dz * right, y + slope * ahead + up, z + dz * ahead + dx * right, radius * size);
    put(0, fleet.measures[kind].size[0] / 2 + POOL_AHEAD, POOL_LIFT, 0, -POOL.radius);
    // Both halves of a scooter's one lamp shine as one.
    fleet.lamps[kind].forEach((lamp, k) => put(1 + k, lamp.x, lamp.y, lamp.z, k && kind === 'scooter' ? 0 : HAZE.radius));
  };

  const groups = { car: everybody.filter(({ kind }) => kind !== 'bus' && kind !== 'scooter'), bus: everybody.filter(({ kind }) => kind === 'bus'), scooter: everybody.filter(({ kind }) => kind === 'scooter') };
  const smokes = (Object.keys(groups) as (keyof typeof groups)[]).filter((name) => groups[name].length > 0).map((name) => ({ smoke: new Exhaust(`${name}-smoke`, groups[name].map(({ kind }) => fleet.measures[kind].pipe), SMOKES[name]), of: groups[name], stays: name === 'bus' }));

  const group = new Group();
  group.name = 'traffic';
  const riders = [helmets, ...bodies.flat().map(({ mesh }) => mesh)];
  for (const mesh of riders) {
    mesh.receiveShadow = true;
    mesh.renderOrder = -0.32;
    mesh.raycast = () => {};
  }
  group.add(fleet.group, ...riders, riderShades.mesh, lights, ...smokes.map(({ smoke }) => smoke.mesh));

  const turns = new Turns(everybody.length);
  const [behind, body, upright] = [moment(), new Float32Array(16), new Float32Array(16)];
  /** Where somebody is at a second, and how big yet. */
  const placed = ({ drive, start }: Driver, seconds: number, out: Moment): number => {
    const { gone } = drive.at((start + seconds) % drive.takes, out);
    return Math.max(0, Math.min(1, gone / FADE_M, (drive.length - gone) / FADE_M));
  };
  /** Of what looks to +x the matrix for somebody who looks to +z, so far before it and up in it. */
  const facing = (place: Float32Array, ahead: number, up: number, out: Float32Array): Float32Array => {
    for (let k = 0; k < 3; k++) {
      out[k] = -place[8 + k]!;
      out[4 + k] = place[4 + k]!;
      out[8 + k] = place[k]!;
      out[12 + k] = place[12 + k]! + place[k]! * ahead + place[4 + k]! * up;
    }
    out[15] = 1;
    return out;
  };
  const seated = ({ now, size, rider }: Driver, place: Float32Array): void => {
    const { figure, dress } = rider!;
    const near = fleet.sight.far(now.x, now.y, now.z) < NEAR_M[light ? 1 : 0];
    const [who, pose, back] = [bodies[figure]![near ? 0 : 1]!, poses[figure]!, seat.seat[0]];
    // Near by he has a real helmet; under it his hair is dark and smooth.
    const { matrix, at } = who.add(pose, near ? { ...dress, helmet: 1 } : dress);
    matrix.set(facing(place, back, pose[12]!, body), at);
    if (near) {
      const [ahead, up] = heads[figure]!;
      const n = helmets.count++;
      helmets.instanceMatrix.array.set(place, n * 16);
      for (let k = 0; k < 3; k++) helmets.instanceMatrix.array[n * 16 + 12 + k]! += place[k]! * (back + ahead) + place[4 + k]! * (pose[12]! + up);
      HELMET_TINTS[dress.helmet - 1]!.toArray(helmets.instanceColor!.array, n * 3);
    }
    riderShades.add(facing(placeOf(now, size, 0, upright), 0, 0, body), pose, who.joints, back);
  };

  let shown = 0;
  return {
    group,
    measures: fleet.measures,
    everybody,
    finest: (root) => fleet.finest(root),
    show(finest) {
      if (finest) comeIn(finest.material, shown);
      fleet.show(finest);
    },
    setOpacity(opacity) {
      shown = come.value = opacity;
      for (const material of [...fleet.materials, ...riders.map((mesh) => mesh.material as Material)]) comeIn(material, opacity);
      for (const { mesh } of [fleet.shades, riderShades]) (mesh.material as Material).opacity = opacity;
      for (const mesh of [lights, ...smokes.map(({ smoke }) => smoke.mesh)]) mesh.material.uniforms['opacity']!.value = opacity;
    },
    move(seconds, camera, open = true, atOnce = false) {
      group.visible = seconds !== null;
      if (seconds === null) {
        for (const { smoke } of smokes) smoke.show(null);
        for (const one of everybody) one.size = 0;
        return false;
      }
      fleet.look(camera);
      for (const mesh of [...riders, riderShades.mesh]) mesh.count = 0;
      lights.visible = night.value > 0;
      let cars = false;
      everybody.forEach((one, i) => {
        const bus = one.kind === 'bus';
        // The buses go on when the road is closed.
        const there = bus || turns.there(i, Math.floor((one.start + seconds) / one.drive.takes), open, atOnce);
        cars ||= there && !bus;
        one.size = there ? placed(one, seconds, one.now) : 0;
        const place = fleet.add(one.kind, one.now, one.size, one.tint, one.extra);
        if (place && one.rider) seated(one, place);
        if (lights.visible) shine(one, i);
      });
      for (const { smoke, of, stays } of smokes) {
        of.forEach((one, i) => one.size > 0 && smoke.follow(i, seconds, (then) => ({ size: placed(one, then, behind), spot: behind })));
        // Behind cars that left with a jump of the clock nothing stays in the air.
        smoke.show(atOnce && !cars && !stays ? null : seconds);
      }
      spots.needsUpdate = lights.visible;
      fleet.send();
      for (const filled of [...bodies.flat(), riderShades]) filled.send();
      sendUsed(helmets, helmets.instanceColor!);
      return cars;
    },
    dispose() {
      fleet.dispose();
      for (const mesh of [...riders, riderShades.mesh]) {
        mesh.geometry.dispose();
        (mesh.material as Material).dispose();
        mesh.dispose();
      }
      for (const mesh of [lights, ...smokes.map(({ smoke }) => smoke.mesh)]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  };
}
