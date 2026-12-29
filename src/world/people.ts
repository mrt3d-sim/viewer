import { Color, DynamicDrawUsage, Frustum, Group, InstancedMesh, MathUtils, Matrix4, Sphere, Vector3, type Camera, type CatmullRomCurve3, type IUniform, type Material, type Object3D } from 'three';
import { CROWD_IDS, type CrowdId } from '../assets/manifest';
import { mulberry32 } from '../crowd/mulberry32';
import { meshPart } from '../scene/meshPart';
import { LONGEST, PeopleShades, sendUsed, ThingShades, thrownBy, type Caster } from '../scene/thrown';
import { comeIn, nextFrame } from '../scene/warmUp';
import { CAR_FREE, crowdedness, type RoadNow } from './carFree';
import { Exhaust } from './exhaust';
import { Bodies, canWalk, type Dress } from './figures';
import { ISLAND, ISLAND_Y, POND } from './fountain';
import { BICYCLE, boarding, CAMERA, cycle, cycling, GLIDE_M, kneeling, lookUp, photographing, POSE_SIZE, posing, riding, RUN, SHORT_STEPS, skating, stepping, WALK, type Gait, type Joints, type Pose } from './gait';
import { barrier, bicycle, board, camera, CASTERS, cone, motorcycle, skate } from './rides';
import { solidMaterial, type Solid } from './solid';
import { groundAt } from './thamrin';
import { lane, Turns, type Across } from './traffic';

/** A place on the ground, and the way one looks there: x and z of a step of one metre. */
export interface Spot {
  x: number;
  y: number;
  z: number;
  dx: number;
  dz: number;
}

const STEP_M = 0.5;
/** Along the road at one speed: everybody on it keeps the distance to the next one. */
export interface Line {
  /** A `Spot` every half metre. */
  at: Float32Array;
  length: number;
  speed: number;
  /** Seconds from end to end. */
  takes: number;
}

/** `back`: against the traffic. `right`: so many metres to the right of the curve. */
function line(curve: CatmullRomCurve3, speed: number, { ends: [south, north], back = false, right = 0 }: { ends: readonly [number, number]; back?: boolean; right?: number }): Line {
  const parts = Math.round(curve.getLength() / STEP_M);
  const points = curve.getSpacedPoints(parts).filter(({ x }) => x > south && x < north);
  if (back) points.reverse();
  const at = new Float32Array(points.length * 5);
  points.forEach((p, i) => {
    const [a, b] = [points[Math.max(0, i - 1)]!, points[Math.min(points.length - 1, i + 1)]!];
    const far = Math.hypot(b.x - a.x, b.z - a.z);
    const [dx, dz] = [(b.x - a.x) / far, (b.z - a.z) / far];
    const [x, z] = [p.x - dz * right, p.z + dx * right];
    at.set([x, groundAt(x, z), z, dx, dz], i * 5);
  });
  const length = ((points.length - 1) * curve.getLength()) / parts;
  return { at, length, speed, takes: length / speed };
}

function along({ at, length }: Line, metres: number, right: number, out: Spot): Spot {
  const last = at.length / 5 - 1;
  const place = MathUtils.clamp(metres / length, 0, 1) * last;
  const i = Math.min(last - 1, Math.floor(place));
  const [x, y, z, dx, dz] = [0, 1, 2, 3, 4].map((k) => MathUtils.lerp(at[i * 5 + k]!, at[i * 5 + 5 + k]!, place - i)) as [number, number, number, number, number];
  return Object.assign(out, { x: x - dz * right, y, z: z + dx * right, dx, dz });
}

type Thing = 'bicycle' | 'motorcycle' | 'board' | 'skates' | 'camera' | 'cone' | 'barrier';

interface Person {
  /** Of `CROWD_IDS`. */
  figure: number;
  size: number;
  dress: Dress;
  /** One cycle of the movement, see `cycle`. */
  poses: Float32Array;
}
export interface Placed {
  person?: Person;
  thing?: Thing;
  tint: Color;
  /** 0 to 1: the lower, the longer this one is there; the share of people who are there says how high it goes. */
  rank: number;
}
export interface Mover extends Placed {
  person: Person;
  line: Line;
  /** Seconds ahead of the first one. */
  start: number;
  /** Metres to the right of the line. */
  right: number;
  /** Metres of one cycle, and where in it this one began. */
  stride: number;
  phase: number;
}
export interface Stander extends Placed {
  at: Spot;
}
export interface Roster {
  /** On a car-free Sunday. */
  walking: Mover[];
  standing: Stander[];
  /** On all other days. */
  motorcycles: Mover[];
}

/** How far people have the road, from south to north. */
const PEOPLE_ENDS = [-530, 96] as const;
const EVERYWHERE = [-Infinity, Infinity] as const;
/** Shares of the width that people have, from the bus lane to the kerb (`assumption`): wheels, runners, walkers. In each pair the second goes against the traffic. */
const LINES = {
  wheels: [[0.05, 5], [0.17, 3.8]],
  runners: [[0.32, 2.9], [0.44, 2.7]],
  walkers: [[0.62, 1.25], [0.8, 1.15]],
} as const;
/** On each of the four lines of a kind, on a desktop and on a phone; of the walkers: groups. */
const MANY = { wheels: [30, 16], runners: [32, 17], walkers: [64, 34], motorcycles: [8, 5], photographers: [10, 5], parties: [5, 2] } as const;
/** Who walks together: metres to the right and before the middle, and whether it is a child. */
const TOGETHER: readonly (readonly (readonly [right: number, before: number, child?: true])[])[] = [
  [[0, 0]],
  [[-0.31, 0], [0.31, 0.06]],
  [[-0.31, 0], [0.31, 0.1], [0, 0.85, true]],
  [[-0.31, 0.04], [0.31, 0]],
  [[0, 0]],
  [[-0.31, 0], [0.31, 0.05], [0.05, 0.9, true], [-0.1, -0.85, true]],
  [[-0.31, 0.08], [0.31, 0]],
  [[0, 0]],
];

const colors = (...hex: string[]): Color[] => hex.map((c) => new Color(c));
const SHIRTS = colors('#D9483B', '#ECEBE6', '#2F5FA8', '#E9B23A', '#343A46', '#3C9D97', '#D97F9C', '#7DB3DE', '#7F5DA6', '#B9BDC2', '#5C7F4F', '#A9D3B8', '#7A3B4A', '#B9CC4B', '#B9A8DC');
const TROUSERS = colors('#272C3A', '#38475C', '#4A3D38', '#1F2023', '#6B6F76', '#8C8375');
/** No green, orange or yellow: those would be an operator's. */
const JACKETS = colors('#343A46', '#565E69', '#713033', '#2F4A73', '#85827A', '#574A44');
const PAINTS = colors('#C9352B', '#2C62A5', '#E8E6E0', '#24282D', '#3C9D97', '#D9A32B', '#8A9097');
const PLAIN = new Color('#FFFFFF');

const [OFFICE, HIJAB, STUDENT, ELDER, CASUAL, WOMAN] = ['crowd-office', 'crowd-hijab', 'crowd-student', 'crowd-elder', 'crowd-casual', 'crowd-woman-casual'].map((id) => CROWD_IDS.indexOf(id as CrowdId)) as [number, number, number, number, number, number];
/** Without a backpack and without a long dress. */
const SPORTY = [OFFICE, WOMAN, OFFICE, ELDER, WOMAN];
const ANYBODY = [CASUAL, HIJAB, OFFICE, WOMAN, STUDENT, ELDER];

/** Lines across the car lanes where cones and barriers stand: at both ends of the road, and where the other streets meet the roundabout (x and z, from the map; how it is closed is an `assumption`). */
export const CLOSED: readonly (readonly [readonly [number, number], readonly [number, number]])[] = [
  [[98.5, 9.1], [98.5, 14.6]],
  [[98.5, -8.5], [98.5, -14]],
  [[-534, 7.9], [-534, 18.2]],
  [[-534, -4.8], [-534, -14.8]],
  [[-351, -68], [-351, -62]],
  [[-337, -45], [-333, -45]],
  [[-327, 40], [-320, 40]],
  [[-439, 54], [-432, 54]],
  [[-420, 62], [-420, 67]],
];
/** Photographers stand at the edge of the road, x in the east and in the west. */
const SHOOT_FROM = [[-38, -240, 40, -95, -146], [-70, -228, 20, -128, -262]] as const;
const EDGE = 0.96;
/** Before the water, in degrees round the pond; between the flower beds. */
const PARTIES = [0, 178, 70, 285, 105] as const;

/** Everybody, with a place in time or on the ground. `joints`: of each figure. */
export async function roster(joints: readonly Joints[], light: boolean, next: () => Promise<void> = nextFrame): Promise<Roster> {
  const rand = mulberry32(510);
  const many = (kind: keyof typeof MANY): number => MANY[kind][light ? 1 : 0];
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;
  const poses = new Map<string, Float32Array>();
  const moving = (name: string, figure: number, pose: (j: Joints, phase: number) => Pose): Float32Array => {
    const key = `${name} ${figure}`;
    if (!poses.has(key)) poses.set(key, cycle((phase) => pose(joints[figure]!, phase)));
    return poses.get(key)!;
  };
  // Neighbours in the list come at very different hours, so that a few people are everywhere and not all in one place.
  let ranked = 0;
  const rank = (): number => (++ranked * 0.618034) % 1;
  // Each figure wears all the shirts in turn: where two of them are near each other they do not look like twins.
  const worn = CROWD_IDS.map(() => Math.floor(rand() * SHIRTS.length));
  const shirt = (figure: number): Color => SHIRTS[(worn[figure] = (worn[figure]! + 4) % SHIRTS.length)]!;
  const across = (share: number) => ([, , , from, to]: Across): number => MathUtils.lerp(from, to, share);
  const both = [-1, 1] as const;

  const walking: Mover[] = [];
  for (const side of both) {
    for (const kind of ['wheels', 'runners', 'walkers'] as const) {
      for (const [i, [share, speed]] of LINES[kind].entries()) {
        await next();
        const on = line(lane(side, across(share)), speed, { ends: PEOPLE_ENDS, back: i > 0 });
        const n = many(kind);
        const first = rand() * on.takes;
        for (let k = 0; k < n; k++) {
          const start = first + ((k + 0.45 * rand()) * on.takes) / n;
          const base = { line: on, start, rank: rank(), right: 0, phase: rand(), tint: PLAIN };
          const sport = (figure: number): Dress => ({ shirt: shirt(figure), style: figure === WOMAN ? 0 : 1, trousers: pick(TROUSERS), helmet: 0 });
          const figure = SPORTY[(k + i + (side > 0 ? 2 : 0)) % SPORTY.length]!;
          const size = 0.96 + rand() * 0.08;
          if (kind === 'runners') walking.push({ ...base, stride: RUN.stride * size, person: { figure, size, dress: sport(figure), poses: moving('run', figure, (j, p) => stepping(j, RUN, p)) } });
          else if (kind === 'wheels') {
            const thing: Thing = i > 0 && k % 2 === 0 ? (k % 4 === 0 ? 'skates' : 'board') : 'bicycle';
            const helmet = thing === 'board' ? 0 : ([1, 2, 0, 3, 2] as const)[k % 5]!;
            const [stride, pose] = { bicycle: [BICYCLE.gear, cycling], skates: [GLIDE_M, skating], board: [GLIDE_M, boarding] }[thing as 'bicycle' | 'skates' | 'board'] as [number, (j: Joints, phase: number) => Pose];
            walking.push({ ...base, stride, thing, tint: pick(PAINTS), person: { figure, size: thing === 'bicycle' ? 1 : size, dress: { ...sport(figure), helmet }, poses: moving(thing, figure, pose) } });
          } else {
            const group = TOGETHER[(k * 3 + i) % TOGETHER.length]!;
            group.forEach(([right, before, child], m) => {
              const who = child ? (m % 2 ? OFFICE : WOMAN) : ANYBODY[(k * 2 + m + i) % ANYBODY.length]!;
              const tall = child ? 0.62 + rand() * 0.1 : 0.95 + rand() * 0.1;
              const gait: Gait = who === HIJAB ? SHORT_STEPS : WALK;
              walking.push({ ...base, start: start + before / speed, right, phase: rand(), stride: gait.stride * tall, person: { figure: who, size: tall, dress: { shirt: shirt(who), style: child ? 1 : 0, trousers: pick(TROUSERS), helmet: 0 }, poses: moving('walk', who, (j, p) => stepping(j, gait, p)) } });
            });
          }
        }
      }
    }
  }

  const motorcycles: Mover[] = [];
  for (const side of both) {
    for (const [at, right, speed] of [[([, inner, outer]: Across) => (inner + outer) / 2, 0, 12.5], [([, , outer]: Across) => outer, -1.5, 10.8]] as const) {
      await next();
      const on = line(lane(side, at), speed, { ends: EVERYWHERE, right });
      const n = many('motorcycles');
      const first = rand() * on.takes;
      for (let k = 0; k < n; k++) {
        const figure = [OFFICE, WOMAN, OFFICE, ELDER][k % 4]!;
        const dress: Dress = { shirt: pick(JACKETS), style: 0, trousers: pick(TROUSERS), helmet: ([1, 2, 1, 3, 2] as const)[k % 5]! };
        motorcycles.push({ line: on, start: first + ((k + 0.5 * rand()) * on.takes) / n, right: 0, rank: 0, stride: 1, phase: 0, thing: 'motorcycle', tint: pick(PAINTS), person: { figure, size: 1, dress, poses: moving('ride', figure, (j) => riding(j)) } });
      }
    }
  }

  const standing: Stander[] = [];
  const looking = (x: number, y: number, z: number, atX: number, atZ: number): Spot => {
    const far = Math.hypot(atX - x, atZ - z);
    return { x, y, z, dx: (atX - x) / far, dz: (atZ - z) / far };
  };
  const stand = (at: Spot, figure: number, name: string, pose: (j: Joints) => Pose, more: Partial<Stander> = {}, dress: Partial<Dress> = {}, size = 1): void => {
    standing.push({ at, rank: rank(), tint: PLAIN, person: { figure, size, dress: { shirt: shirt(figure), style: 0, trousers: pick(TROUSERS), helmet: 0, ...dress }, poses: moving(name, figure, pose) }, ...more });
  };
  for (let k = 0; k < many('photographers'); k++) {
    const east = k % 2 === 0;
    const x = SHOOT_FROM[east ? 0 : 1][k >> 1]!;
    // The runners who go with the traffic come towards the camera.
    const [here, there] = [[EDGE, x], [0.36, x + (east ? 9 : -9)]].map(([share, at]) => across(share!)(crossing(east ? 1 : -1, at!))) as [number, number];
    const kneels = k % 3 === 1;
    stand(looking(x, groundAt(x, here), here, x + (east ? 9 : -9), there), [CASUAL, OFFICE, STUDENT, WOMAN][k % 4]!, kneels ? 'kneel' : 'shoot', kneels ? kneeling : photographing, { thing: 'camera' });
  }
  for (let k = 0; k < many('parties'); k++) {
    const angle = MathUtils.degToRad(PARTIES[k]!);
    const place = (r: number, aside: number): [number, number] => [POND.x + Math.cos(angle) * r - Math.sin(angle) * aside, POND.z + Math.sin(angle) * r + Math.cos(angle) * aside];
    const [cx, cz] = place(49, 0);
    const people = [3, 2, 4, 3, 2][k]!;
    const together = rank();
    for (let m = 0; m < people; m++) {
      const [x, z] = place(45.2 + (m % 2) * 0.12, (m - (people - 1) / 2) * 0.62);
      const child = people > 2 && m === 1;
      stand(looking(x, ISLAND_Y, z, cx, cz), child ? WOMAN : ANYBODY[(k + m * 2) % ANYBODY.length]!, `pose ${m}`, (j) => posing(j, m), { rank: together }, {}, child ? 0.68 : 1);
    }
    const [bx, bz] = place(45, 0);
    stand(looking(cx, ISLAND_Y, cz, bx, bz), [OFFICE, WOMAN, CASUAL][k % 3]!, k % 2 ? 'kneel' : 'shoot', k % 2 ? kneeling : photographing, { thing: 'camera', rank: together });
  }
  for (const [k, [[ax, az], [bx, bz]]] of CLOSED.entries()) {
    const wide = Math.hypot(bx - ax, bz - az);
    const [ux, uz] = [(bx - ax) / wide, (bz - az) / wide];
    // They face away from the island, where the cars come from.
    const sign = Math.sign(((ax + bx) / 2 - ISLAND.x) * uz - ((az + bz) / 2 - ISLAND.z) * ux);
    const at = (metres: number, out = 0): Spot => {
      const [x, z] = [ax + ux * metres + uz * sign * out, az + uz * metres - ux * sign * out];
      return { x, y: groundAt(x, z), z, dx: uz * sign, dz: -ux * sign };
    };
    const n = Math.max(1, Math.round((wide - 0.6) / 2.7));
    const each = wide / n;
    for (let i = 0; i <= n; i++) {
      standing.push({ at: at(i * each, i % 2 ? 0.7 : 0.4), rank: -1, thing: 'cone', tint: PLAIN });
      if (i < n) standing.push({ at: at((i + 0.5) * each), rank: -1, thing: 'barrier', tint: PLAIN });
    }
    if (!light || k % 2 === 0) stand(at(wide * 0.3, -1.2), k % 2 ? OFFICE : ELDER, 'guard', (j) => posing(j, 2), { rank: -1 }, { shirt: SHIRTS[4]!, style: 2, trousers: TROUSERS[3]!, helmet: 0 });
  }
  return { walking, standing, motorcycles };
}

/** Across the road at an x, on the straight part. */
function crossing(side: -1 | 1, x: number): Across {
  return [0, 1, 2, 3, 4].map((k) => {
    const points = lane(side, (at) => at[k]!).points;
    const i = points.findIndex((p, n) => n > 0 && (p.x - x) * (points[n - 1]!.x - x) <= 0);
    const [a, b] = [points[i - 1]!, points[i]!];
    return MathUtils.mapLinear(x, a.x, b.x, a.z, b.z);
  }) as unknown as Across;
}

/** Over this many metres one comes in and goes out at the ends of a line. */
const FADE_M = { people: 5, motorcycles: 18 } as const;

/** Who is there, and how big yet: who comes or goes before one's eyes does so in this time. */
const GROW_S = 0.6;
/** Those who stand somewhere come and go only where nobody sees it, or this far off. */
const UNSEEN_M = 140;
/** A moment for people who ask for less motion. */
const STILL_S = 1000;

export class Presence {
  readonly walking: Float32Array;
  readonly standing: Float32Array;
  readonly motorcycles: Float32Array;
  private readonly turns: Record<'walking' | 'motorcycles', Turns>;
  private readonly stands: Uint8Array;
  private readonly who: Roster;
  private last = NaN;

  constructor(who: Roster) {
    this.who = who;
    this.walking = new Float32Array(who.walking.length);
    this.standing = new Float32Array(who.standing.length);
    this.motorcycles = new Float32Array(who.motorcycles.length);
    this.stands = new Uint8Array(who.standing.length);
    this.turns = { walking: new Turns(who.walking.length), motorcycles: new Turns(who.motorcycles.length) };
  }

  /** People or barriers are on the road: no car may come. */
  get busy(): boolean {
    return this.walking.some(Boolean) || this.standing.some(Boolean);
  }

  /** `cars`: one of them is still on the road. `seen`: whether somebody could see what happens at a place. */
  update(seconds: number | null, { closed, minute, fast, jump }: RoadNow, cars: boolean, seen: (at: Spot) => boolean): void {
    const now = seconds ?? STILL_S;
    // They come some pictures after the streets: nobody has seen the road without them, unless a car is on it.
    const atOnce = jump || seconds === null || (Number.isNaN(this.last) && !cars);
    const placed = atOnce || fast;
    const step = atOnce ? 1 : Math.min(1, Math.max(0, now - this.last) / GROW_S) || 0;
    this.last = now;
    const grow = (size: Float32Array, i: number, there: boolean, by = step): void => {
      size[i] = MathUtils.clamp(size[i]! + (there ? by : -by), 0, 1);
    };
    const roadFree = closed && (atOnce || (!cars && !this.motorcycles.some(Boolean)));
    const share = crowdedness(minute);
    const left = (CAR_FREE.until - minute) * 60;
    this.who.walking.forEach(({ line: { takes }, start, rank }, i) => {
      const turn = Math.floor((start + now) / takes);
      const wanted = roadFree && rank < share;
      // At the speed of life everybody walks on to the end of the road, and nobody starts who would be there after ten.
      grow(this.walking, i, this.turns.walking.there(i, turn, wanted && left > (placed ? (turn + 1) * takes - start - now : takes), placed), fast ? step : 1);
    });
    const [soon, busy] = [crowdedness(minute + 5), !atOnce && this.busy];
    this.who.standing.forEach(({ at, rank }, i) => {
      const wanted = roadFree && rank < soon ? 1 : 0;
      if (wanted !== this.stands[i] && (placed || !closed || !seen(at))) this.stands[i] = wanted;
      grow(this.standing, i, this.stands[i] === 1);
    });
    this.who.motorcycles.forEach(({ line: { takes }, start }, i) => {
      const there = this.turns.motorcycles.there(i, Math.floor((start + now) / takes), !closed && !busy, atOnce);
      this.motorcycles[i] = there && seconds !== null ? 1 : 0;
    });
  }
}

/** Where one is at a time, and how big: at the ends of the line they come in and go out. */
export function markOf({ line: on, start, right }: Mover, seconds: number | null, fade: number, out: Spot): { spot: Spot; metres: number; size: number } {
  const metres = ((start + (seconds ?? STILL_S)) % on.takes) * on.speed;
  return { spot: along(on, metres, right, out), metres, size: MathUtils.clamp(Math.min(metres, on.length - metres) / fade, 0, 1) };
}

/** Nearer than this one sees the finer figures; on a phone. */
const NEAR_M = [45, 20] as const;
const HIGH_M = 0.9;

export interface People {
  group: Group;
  /** People or barriers are on the road. */
  readonly busy: boolean;
  setOpacity(opacity: number): void;
  move(seconds: number | null, now: RoadNow, cars: boolean, camera: Camera): void;
  dispose(): void;
}

/**
 * People on the road on a car-free Sunday, and the motorcycles of all other days: decoration, not data (`assumption`), like the traffic. Everybody's
 * place is a formula of the time; only who is there is kept from frame to frame. `figures`: those of the station; without the parts of their bodies nobody comes.
 */
export async function people(figures: Record<CrowdId, Object3D[]>, night: IUniform<number>, light: boolean, next: () => Promise<void> = nextFrame): Promise<People | null> {
  const parts = CROWD_IDS.map((id) => [figures[id][1]!, figures[id][2]!].map(meshPart));
  if (!parts.flat().every(canWalk)) return null;
  const group = new Group();
  group.name = 'people';
  const come: IUniform<number> = { value: 1 };
  // First with room for one each: who they are comes from the joints of these.
  const joints = parts.map(([near], i) => new Bodies(CROWD_IDS[i]!, near!, 1, come).joints);
  const who = await roster(joints, light, next);
  await next();
  const persons = [...who.walking, ...who.standing, ...who.motorcycles].flatMap(({ person }) => person ?? []);
  const bodies = parts.map((lods, i) => lods.map((part) => new Bodies(CROWD_IDS[i]!, part, Math.max(1, persons.filter(({ figure }) => figure === i).length), come)));
  const material = solidMaterial(night);
  const painted = solidMaterial(night, true);
  const having = (thing: Thing): number => [...who.walking, ...who.standing, ...who.motorcycles].filter((p) => p.thing === thing).length;
  const thing = (name: string, shape: Solid, most: number, of: Material = material): InstancedMesh => {
    const mesh = new InstancedMesh(shape.geometry(), of, most);
    mesh.name = name;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    // A tint on each: without one they would need a shader of their own.
    for (let i = 0; i < most; i++) mesh.setColorAt(i, PLAIN);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.count = 0;
    return mesh;
  };
  const things: Record<Thing, InstancedMesh> = {
    bicycle: thing('bicycle', bicycle(), having('bicycle'), painted),
    motorcycle: thing('motorcycle', motorcycle(), having('motorcycle'), painted),
    board: thing('board', board(), having('board')),
    skates: thing('skates', skate(), 2 * having('skates')),
    camera: thing('camera', camera(), having('camera')),
    cone: thing('cone', cone(), having('cone')),
    barrier: thing('barrier', barrier(), having('barrier')),
  };
  const shades = [new PeopleShades('people-shades', persons.length), new ThingShades('ride-shades', (Object.keys(CASTERS) as Thing[]).reduce((sum, kind) => sum + having(kind), 0))] as const;
  const [ofPeople, ofThings] = shades;
  const smoke = new Exhaust('motorcycles-smoke', Math.max(1, who.motorcycles.length), { at: [-0.95, 0.36, 0.17], share: 0.8, thick: 0.62, pale: 0.6, life: 1.7 });
  const meshes = [...Object.values(things), ...bodies.flat().map(({ mesh }) => mesh), ...shades.map(({ mesh }) => mesh)];
  for (const mesh of meshes) mesh.raycast = () => {};
  for (const mesh of [...Object.values(things), ...bodies.flat().map((body) => body.mesh)]) mesh.renderOrder = -0.32;
  group.add(...meshes, smoke.mesh);

  const presence = new Presence(who);
  const [frustum, ball, matrix, eye] = [new Frustum(), new Sphere(new Vector3(), 1.6), new Matrix4(), new Vector3()];
  const [spot, behind, row] = [{ x: 0, y: 0, z: 0, dx: 1, dz: 0 }, { x: 0, y: 0, z: 0, dx: 1, dz: 0 }, new Float32Array(POSE_SIZE)];
  /** From somebody to the middle of the shadow, which is long while the sun is low: whoever is just out of the picture still throws it into it. */
  const lean = { x: 0, z: 0 };
  const inView = ({ x, y, z }: Spot): boolean => {
    ball.center.set(x + lean.x, y + HIGH_M, z + lean.z);
    return frustum.intersectsSphere(ball);
  };
  const farOff = ({ x, y, z }: Spot): number => Math.hypot(x - eye.x, y + HIGH_M - eye.y, z - eye.z);
  /** `ahead` and `up`: metres from the spot. The front of a thing is +x, that of a figure +z. */
  const put = (kind: Thing, { x, y, z, dx, dz }: Spot, size: number, tint: Color, ahead = 0, up = 0, left = 0): void => {
    const mesh = things[kind];
    const n = mesh.count++;
    const place = [dx * size, 0, dz * size, 0, 0, size, 0, 0, -dz * size, 0, dx * size, 0, x + dx * ahead + dz * left, y + up, z + dz * ahead - dx * left, 1];
    mesh.instanceMatrix.array.set(place, n * 16);
    const caster: Caster | undefined = (CASTERS as Partial<Record<Thing, Caster>>)[kind];
    if (caster) ofThings.add(place, caster);
    tint.toArray(mesh.instanceColor!.array, n * 3);
  };
  const draw = ({ person, thing: with_, tint }: Placed, at: Spot, phase: number, size: number): void => {
    if (!person) {
      put(with_!, at, size, tint);
      return;
    }
    const { figure, dress, poses } = person;
    const tall = person.size * size;
    lookUp(poses, phase, row);
    const [up, side] = [row[12]! * tall, row[13]! * tall];
    const ahead = with_ === 'bicycle' ? BICYCLE.seat[0] : 0;
    const { x, y, z, dx, dz } = at;
    const body = bodies[figure]![farOff(at) < NEAR_M[light ? 1 : 0] ? 0 : 1]!;
    const { matrix: out, at: n } = body.add(row, dress);
    const facing = [dz * tall, 0, -dx * tall, 0, 0, tall, 0, 0, dx * tall, 0, dz * tall, 0];
    out.set([...facing, x + dz * side + dx * ahead * tall, y + up, z - dx * side + dz * ahead * tall, 1], n);
    ofPeople.add([...facing, x, y, z, 1], row, joints[figure]!, ahead);
    if (with_ === 'bicycle' || with_ === 'motorcycle') {
      put(with_, at, size, tint);
      return;
    }
    if (with_ === 'board') put('board', at, size, tint, 0.05 * tall);
    const { hip, knee, shoulder } = joints[figure]!;
    if (with_ === 'camera') put('camera', at, tall, PLAIN, (CAMERA.ahead + 0.05) * tall, (shoulder + CAMERA.over) * tall + up);
    if (with_ === 'skates') {
      for (const [k, left] of [[0, 1], [2, -1]] as const) {
        const [a, b, out_] = [row[k]!, row[k]! - row[k + 1]!, row[left > 0 ? 9 : 10]!];
        const under = (hip - knee) * Math.cos(a) + knee * Math.cos(b);
        put('skates', at, tall, PLAIN, ((hip - knee) * Math.sin(a) + knee * Math.sin(b)) * tall, up + (hip - under * Math.cos(out_)) * tall, left * (0.08 + under * Math.sin(out_)) * tall + side);
      }
    }
  };
  return {
    group,
    get busy() {
      return presence.busy;
    },
    setOpacity(opacity) {
      come.value = opacity;
      smoke.mesh.material.uniforms['opacity']!.value = opacity;
      for (const { mesh } of shades) (mesh.material as Material).opacity = opacity;
      for (const own of [material, painted, ...bodies.flat().map(({ mesh }) => mesh.material as Material)]) comeIn(own, opacity);
    },
    move(seconds, now, cars, view) {
      view.updateMatrixWorld();
      group.updateWorldMatrix(true, false);
      frustum.setFromProjectionMatrix(matrix.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse).multiply(group.matrixWorld));
      group.worldToLocal(eye.setFromMatrixPosition(view.matrixWorld));
      const { x: east, y: up, z: south } = thrownBy.from.value;
      const flat = Math.hypot(east, south);
      const half = Math.min(HIGH_M / Math.max(up, 0.02), (LONGEST * HIGH_M) / (flat || 1));
      Object.assign(lean, { x: -east * half, z: -south * half });
      ball.radius = 1.6 + flat * half;
      presence.update(seconds, now, cars, (at) => inView(at) && farOff(at) < UNSEEN_M);
      for (const mesh of meshes) mesh.count = 0;
      if (seconds !== null) who.motorcycles.forEach((mover, i) => presence.motorcycles[i] && smoke.follow(i, seconds, (then) => markOf(mover, then, FADE_M.motorcycles, behind)));
      smoke.show(now.jump && !presence.motorcycles.some(Boolean) ? null : seconds);
      for (const [list, there, fade] of [[who.walking, presence.walking, FADE_M.people], [who.motorcycles, presence.motorcycles, FADE_M.motorcycles]] as const) {
        list.forEach((mover, i) => {
          if (!there[i]) return;
          const { metres, size } = markOf(mover, seconds, fade, spot);
          if (size > 0 && inView(spot)) draw(mover, spot, metres / mover.stride + mover.phase, size * there[i]!);
        });
      }
      who.standing.forEach((stander, i) => {
        if (presence.standing[i] && inView(stander.at)) draw(stander, stander.at, 0, presence.standing[i]!);
      });
      for (const mesh of Object.values(things)) sendUsed(mesh, mesh.instanceColor!);
      for (const filled of [...bodies.flat(), ...shades]) filled.send();
    },
    dispose() {
      smoke.mesh.geometry.dispose();
      smoke.mesh.material.dispose();
      for (const mesh of meshes) {
        mesh.geometry.dispose();
        for (const m of [mesh.material].flat()) m.dispose();
        mesh.dispose();
      }
    },
  };
}
