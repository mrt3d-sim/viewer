import { Color, DynamicDrawUsage, Group, MathUtils, type Camera, type InstancedBufferAttribute, type IUniform, type Object3D, type Vector3 } from 'three';
import { mulberry32 } from '../crowd/mulberry32';
import { nextFrame } from '../scene/warmUp';
import { ARCHES } from './busStation';
import { Drive, moment, type Manner, type Moment } from './drive';
import { Exhaust, type Smoke } from './exhaust';
import { BAYS } from './forecourts';
import { glows, POOL_LIFT, type Glow } from './glow';
import { lane, type Across } from './lanes';
import { Turns } from './turns';
import { EXTRA, Fleet, KINDS, RIDERS, type AllMeasures, type Kind, type Level, type Looks, type Many } from './vehicles';

/** How everybody drives, by eye (`assumption`): cars, buses and scooters. */
const CAR: Omit<Manner, 'speed'> = { brakes: 1.7, gains: 1.1, side: 1.9, rear: 1.32, axles: 2.7, lean: 0.014, dip: 0.009 };
const BUS: Manner = { speed: 9, brakes: 1.1, gains: 0.9, side: 1.2, rear: 2.55, axles: 5.95, lean: 0.012, dip: 0.007 };
const SCOOTER: Omit<Manner, 'speed'> = { brakes: 1.8, gains: 1.6, side: 1.5, rear: 0.48, axles: 1.27, lean: -0.1, dip: 0 };
/** A bus stands so many seconds at the bus station. */
export const STOP_S = 10;

/** Their smoke: about a third of the cars and scooters have some, and most of the buses, whose is thicker and darker. Thin enough to be seen only at the second look. */
const SMOKES = {
  car: { share: 0.35, thick: 0.3, pale: 0.5, life: 1.4 },
  bus: { share: 0.8, thick: 0.45, pale: 0.2, life: 2.2 },
  scooter: { share: 0.35, thick: 0.3, pale: 0.5, life: 1.3 },
} as const satisfies Record<string, Smoke>;

/** Their light at night, by eye (`assumption`): a haze round the head lamps on each side, and a pool on the road so far before the nose. `night` goes up to 2.4. */
const [HAZE, POOL] = [{ radius: 0.5, power: 0.3 }, { radius: 4.4, power: 0.11 }] as const;
const POOL_AHEAD = 3.6;
const LIGHT = '#FFF3E0';

const colors = (...hex: string[]): Color[] => hex.map((c) => new Color(c));
/** Everyday ones, none of a brand or an operator. */
const TINTS = colors('#C6C6C1', '#C6C6C1', '#A9ADB1', '#6B7075', '#33363A', '#33363A', '#8C8375', '#5B2A2C', '#2F3D52');
const PAINTS = colors('#B5342B', '#2C5A94', '#E0DED8', '#24282D', '#24282D', '#4C7F80', '#8A9097');
const [WHITE, SILVER] = colors('#C6C6C1', '#B5B8B9') as [Color, Color];
/** No green, orange or yellow: those would be an operator's. */
const JACKETS = colors('#343A46', '#565E69', '#713033', '#2F4A73', '#85827A', '#574A44');
const TROUSERS = [0x272c3a, 0x38475c, 0x4a3d38, 0x1f2023, 0x6b6f76, 0x7f8076];
const HELMETS = [0x22262b, 0xc9cacb, 0x22262b, 0x8e2b2b, 0xc9cacb];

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
/** Over this many metres one comes in and goes out at the ends of the road, far off. */
const FADE_M = 18;

/** Somebody on the road. */
export interface Driver extends Looks {
  drive: Drive;
  /** Seconds ahead of the first one on its line. */
  start: number;
  now: Moment;
  /** Of its full size, at the ends of the road less; 0: it is not there. */
  size: number;
}

/** Somebody's car that stands in a bay of the forecourts. */
export interface Parked extends Looks {
  now: Moment;
}
/** So many of the bays are taken, on a computer and on a phone (`assumption`), at any hour the same ones: nobody sees one come or go. */
const TAKEN = [0.45, 0.22] as const;

export interface Traffic {
  group: Group;
  measures: AllMeasures;
  everybody: readonly Driver[];
  parked: readonly Parked[];
  /** Of the file with the finest models, which comes last and never on a phone; `show`: from now on it is drawn, or no longer. */
  finest(root: Object3D): Level;
  show(finest: Level | null): void;
  setOpacity(opacity: number): void;
  /** Everybody drives to where he is `seconds` after the start; null: nobody is there but who stands parked. `open`: cars may come, else those on the road drive out; `atOnce`: the clock has jumped, nobody saw them drive. Whether a car or a scooter is on the road. */
  move(seconds: number | null, camera: Camera, open?: boolean, atOnce?: boolean): boolean;
  dispose(): void;
}

/** Who drives where: all on a line by one table, so nobody ever drives into another. A bus stops behind the arch of the bus station that lies farthest ahead. */
export async function drivers(light: boolean, next: () => Promise<void> = nextFrame): Promise<Driver[]> {
  const rand = mulberry32(74);
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;
  const out: Driver[] = [];
  /** `spread`: so much of the way to the next one somebody may be ahead of his place in the row. */
  const line = async (side: -1 | 1, at: (across: Across) => number, manner: Manner, spread: number, who: readonly (Who & Pick<Driver, 'rider'>)[]): Promise<void> => {
    await next();
    const drive = new Drive(lane(side, at), manner);
    who.forEach(({ kind, tint, extra = EXTRA.none, rider }, i) => {
      out.push({ kind, tint: tint ?? pick(kind === 'scooter' ? PAINTS : TINTS), extra, dirt: (out.length * 0.618034) % 1, drive, start: ((i + rand() * spread) * drive.takes) / who.length, now: moment(), size: 0, ...(rider && { rider }) });
    });
  };
  for (const side of [-1, 1] as const) {
    const [from, to] = side < 0 ? ARCHES[2] : ARCHES[0];
    await line(side, ([bus]) => bus, { ...BUS, stop: [(from + to) / 2, STOP_S] }, 0.3, Array.from({ length: BUSES }, () => ({ kind: 'bus', tint: SILVER, extra: side < 0 ? EXTRA.kota : EXTRA.blokM })));
    for (const [k, speed] of [[1, 11.5], [2, 10]] as const) {
      const first = side + 1 + k;
      await line(side, (across) => across[k], { ...CAR, speed }, 0.6, CARS.map((_, i) => CARS[(i + 3 * first) % CARS.length]!));
    }
    const scooters = (): (Who & Pick<Driver, 'rider'>)[] =>
      Array.from({ length: SCOOTERS[light ? 1 : 0] }, (_, i) => ({
        kind: 'scooter',
        extra: i % 3 === 1 ? EXTRA.box : EXTRA.none,
        rider: { who: RIDERS[i % 3 === 2 ? 1 : 0], jacket: pick(JACKETS), trousers: pick(TROUSERS), helmet: HELMETS[i % 5]! },
      }));
    // Between the two lanes, and beside the outer one at the kerb.
    await line(side, ([, inner, outer]) => (inner + outer) / 2, { ...SCOOTER, speed: 12.5 }, 0.5, scooters());
    await line(side, ([, , outer]) => outer, { ...SCOOTER, speed: 10.8, right: -1.95 }, 0.5, scooters());
  }
  return out;
}

/** Who stands in the bays: about every second one has come in backwards, some of them with their front wheels still turned. */
export function parked(light: boolean): Parked[] {
  const rand = mulberry32(75);
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;
  const some = (most: number): number => most * (2 * rand() - 1);
  return BAYS.flatMap(([x, z, turn]): Parked[] => {
    const { kind, tint = pick(TINTS) } = pick(CARS);
    const [stop, way] = [turn, turn + (rand() < 0.5 ? 180 : 0) + some(1.2)].map(MathUtils.degToRad) as [number, number];
    // Never over the stop for its wheels.
    const [back, aside] = [0.25 * rand(), some(0.07)];
    const now = { ...moment(), x: x - back * Math.cos(stop) + aside * Math.sin(stop), z: z - back * Math.sin(stop) + aside * Math.cos(stop), dx: Math.cos(way), dz: Math.sin(way), gone: 2 * rand(), steer: some(0.3) };
    const one = { kind, tint, extra: EXTRA.none, dirt: rand(), parked: true, now } as const;
    return rand() < TAKEN[light ? 1 : 0] ? [one] : [];
  });
}

/**
 * Cars, buses and scooters in the streets: decoration, not data (`assumption`). Everybody's place is a formula of the time, so nothing is kept from frame to frame. `files`: the second and the third size
 * of the models.
 */
export async function traffic(files: readonly [Object3D, Object3D], night: IUniform<number>, light: boolean, next: () => Promise<void> = nextFrame): Promise<Traffic> {
  const [everybody, inBays] = [await drivers(light, next), parked(light)];
  await next();
  const many = Object.fromEntries([...KINDS, ...RIDERS].map((model) => [model, [...everybody, ...inBays].filter(({ kind, rider }) => kind === model || rider?.who === model).length])) as Many;
  const fleet = new Fleet(files, many, night, light);
  await next();

  const lights = glows(everybody.flatMap(() => [POOL, HAZE, HAZE].map((one): Glow => ({ ...one, at: [0, 0, 0], pool: one === POOL, color: LIGHT }))));
  lights.name = 'traffic-lights';
  lights.renderOrder = 0.1;
  lights.raycast = () => {};
  lights.material.uniforms['night'] = night;
  const spots = lights.geometry.getAttribute('spot') as InstancedBufferAttribute;
  spots.setUsage(DynamicDrawUsage);
  const shine = ({ kind, now: { x, y, z, dx, dz, slope }, size }: Driver, i: number, eye: Vector3): void => {
    const put = (k: number, ahead: number, up: number, right: number, radius: number): void => void spots.setXYZW(3 * i + k, x + dx * ahead - dz * right, y + slope * ahead + up, z + dz * ahead + dx * right, radius * size);
    put(0, fleet.measures[kind].size[0] / 2 + POOL_AHEAD, POOL_LIFT, 0, -POOL.radius);
    fleet.lamps[kind].forEach((lamp, k) => {
      // A lamp shines forward: from behind there is no haze to see.
      const [ex, ez] = [eye.x - x - dx * lamp.x, eye.z - z - dz * lamp.x];
      const seen = MathUtils.smoothstep((ex * dx + ez * dz) / Math.hypot(ex, ez), -0.1, 0.4);
      // Both halves of a scooter's one lamp shine as one.
      put(1 + k, lamp.x, lamp.y, lamp.z, k && kind === 'scooter' ? 0 : HAZE.radius * seen);
    });
  };

  const groups = { car: everybody.filter(({ kind }) => kind !== 'bus' && kind !== 'scooter'), bus: everybody.filter(({ kind }) => kind === 'bus'), scooter: everybody.filter(({ kind }) => kind === 'scooter') };
  const smokes = (Object.keys(groups) as (keyof typeof groups)[]).filter((name) => groups[name].length > 0).map((name) => ({ smoke: new Exhaust(`${name}-smoke`, groups[name].map(({ kind }) => fleet.measures[kind].pipe), SMOKES[name]), of: groups[name], stays: name === 'bus' }));

  const group = new Group();
  group.name = 'traffic';
  group.add(fleet.group, lights, ...smokes.map(({ smoke }) => smoke.mesh));

  const turns = new Turns(everybody.length);
  const behind = moment();
  /** Where somebody is at a second, and how big yet. */
  const placed = ({ drive, start }: Driver, seconds: number, out: Moment): number => {
    const { gone } = drive.at((start + seconds) % drive.takes, out);
    return Math.max(0, Math.min(1, gone / FADE_M, (drive.length - gone) / FADE_M));
  };
  return {
    group,
    measures: fleet.measures,
    everybody,
    parked: inBays,
    finest: (root) => fleet.finest(root),
    show: (finest) => fleet.show(finest),
    setOpacity(opacity) {
      fleet.setOpacity(opacity);
      for (const mesh of [lights, ...smokes.map(({ smoke }) => smoke.mesh)]) mesh.material.uniforms['opacity']!.value = opacity;
    },
    move(seconds, camera, open = true, atOnce = false) {
      fleet.look(camera);
      for (const one of inBays) fleet.add(one, one.now, 1);
      lights.visible = seconds !== null && night.value > 0;
      if (seconds === null) {
        for (const { smoke } of smokes) smoke.show(null);
        for (const one of everybody) one.size = 0;
        fleet.send();
        return false;
      }
      let cars = false;
      everybody.forEach((one, i) => {
        const bus = one.kind === 'bus';
        // The buses go on when the road is closed.
        const there = bus || turns.there(i, Math.floor((one.start + seconds) / one.drive.takes), open, atOnce);
        cars ||= there && !bus;
        one.size = there ? placed(one, seconds, one.now) : 0;
        fleet.add(one, one.now, one.size);
        if (lights.visible) shine(one, i, camera.position);
      });
      for (const { smoke, of, stays } of smokes) {
        of.forEach((one, i) => one.size > 0 && smoke.follow(i, seconds, (then) => ({ size: placed(one, then, behind), spot: behind })));
        // Behind cars that left with a jump of the clock nothing stays in the air.
        smoke.show(atOnce && !cars && !stays ? null : seconds);
      }
      spots.needsUpdate = lights.visible;
      fleet.send();
      return cars;
    },
    dispose() {
      fleet.dispose();
      for (const mesh of [lights, ...smokes.map(({ smoke }) => smoke.mesh)]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  };
}
