import { AdditiveBlending, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, Group, InstancedBufferAttribute, InstancedMesh, MathUtils, Mesh, MeshLambertMaterial, Points, PointsMaterial, Vector3, type Camera } from 'three';
import { mulberry32 } from '../crowd/mulberry32';
import { endInSky } from '../scene/skyLook';
import { SUNRISE_MIN, SUNSET_MIN } from '../scene/timeOfDay';
import { ISLAND_Y, POND } from './fountain';
import { Solid, type P3 } from './solid';
import street from './street.json';

/**
 * What flies over the street by day: two flocks, single birds from crown to crown, some on the paving round the pond, and far up a plane now and then. Decoration, not data: every number
 * here is an `assumption`. Heights are metres over the ground of the streets, like all of `src/world`.
 */

/** On a desktop and on a phone. */
type Many = readonly [number, number];

/** Each goes round on an oval: its middle, half its length and width, its height, and seconds for a round. Free of all walls and over all crowns, as the test proves. */
const FLOCKS: readonly { x: number; z: number; long: number; wide: number; y: number; round: number; many: Many }[] = [
  { x: POND.x, z: POND.z, long: 44, wide: 40, y: 33, round: 27, many: [14, 8] },
  // Before the eyes of who stands at Entrance A.
  { x: -112, z: 1.5, long: 60, wide: 17, y: 20.5, round: 30, many: [9, 8] },
];
/** From a tree in the west to a palm or a tree in the east: near these x and z. */
const WAYS: readonly (readonly [west: readonly [number, number], east: readonly [number, number]])[] = [
  [[-114, -20.6], [-131, 19.8]],
  [[-233, -20.6], [-224.4, 29.5]],
  [[-46, -20.6], [-29, 19.8]],
];
const SINGLE = { speed: 9, rest: 7, many: [3, 2] } as const;
/** Between the rim of the pond and the flower beds, on the side of the view of the roundabout: metres from the middle, and degrees. */
export const HOPPING = { r: [POND.r + 1.4, POND.r + 2.9], degrees: [148, 208], many: [7, 4] } as const;
/** Who comes so near, on the ground, sends them up. */
const SCARED_M = 4.5;
const LOW_EYE_M = 4;

/** Metres from beak to tail; the wings reach as far to each side. */
const LONG = { flock: 0.34, single: 0.27, hopping: 0.3 } as const;
const COLOURS = { flock: '#3B3F46', single: '#4A4038', hopping: '#6F747C' } as const;

/** 0 at night to 1 by day: they come one after the other within so many minutes after sunrise, and go before sunset. */
const COME_MIN = 25;
export const birdsAt = (minute: number): number => MathUtils.clamp(Math.min(minute - SUNRISE_MIN, SUNSET_MIN - minute) / COME_MIN, 0, 1);

/** Where one bird of a flock is; `own`: three numbers from −1 to 1 that make it another one than its neighbours. */
export function flockAt(flock: number, own: P3, seconds: number, out: Vector3): Vector3 {
  const { x, z, long, wide, y, round } = FLOCKS[flock]!;
  const u = (2 * Math.PI * seconds) / round + (own[0] * 7) / ((long + wide) / 2);
  // About as fast at the narrow ends as along the sides.
  const a = u + ((long - wide) / (2 * (long + wide))) * Math.sin(2 * u);
  const breath = 1 + 0.08 * Math.sin(seconds * 0.17 + flock);
  const aside = 2.6 * own[1] + 0.9 * Math.sin(seconds * 0.9 + 9 * own[2]);
  const up = 2 * own[2] + 1.6 * Math.sin(seconds * 0.23) + 0.7 * Math.sin(seconds * 1.1 + 9 * own[1]);
  return out.set(x + Math.cos(a) * (long * breath + aside), y + up, z + Math.sin(a) * (wide * breath + aside));
}

const nearest = (flat: readonly number[], [x, z]: readonly [number, number]): [number, number] => {
  let best: [number, number] = [Infinity, Infinity];
  for (let i = 0; i < flat.length; i += 2) {
    const at: [number, number] = [flat[i]! / 10, flat[i + 1]! / 10];
    if (Math.hypot(at[0] - x, at[1] - z) < Math.hypot(best[0] - x, best[1] - z)) best = at;
  }
  return best;
};
/** In the crowns, where nobody sees them come and go. */
const CROWN_M = 5.6;
const PALM_CROWN_M = 11.5;
const ENDS = WAYS.map(([west, east]) => {
  const from = nearest(street.trees, west);
  const [tree, palm] = [nearest(street.trees, east), nearest(street.palms, east)];
  const isPalm = Math.hypot(palm[0] - east[0], palm[1] - east[1]) < Math.hypot(tree[0] - east[0], tree[1] - east[1]);
  const to = isPalm ? palm : tree;
  return [new Vector3(from[0], CROWN_M, from[1]), new Vector3(to[0], isPalm ? PALM_CROWN_M : CROWN_M, to[1])] as const;
});

/** Where a single bird is; false while it sits in a crown. */
export function singleAt(i: number, seconds: number, out: Vector3): boolean {
  const [a, b] = ENDS[i]!;
  const flies = a.distanceTo(b) / SINGLE.speed;
  const leg = flies + SINGLE.rest + 3 * i;
  const t = seconds + 11 * i;
  const back = Math.floor(t / leg) % 2 === 1;
  const s = (t % leg) / flies;
  if (s >= 1) return false;
  out.lerpVectors(back ? b : a, back ? a : b, MathUtils.smootherstep(s, -0.25, 1.25) * 1.22 - 0.11);
  // It gains height with a few beats and falls a little between them.
  out.y += 2.4 * Math.sin(Math.PI * s) + 0.3 * Math.sin(s * 22);
  return true;
}

/** One on the ground. A hop and a flight are the same with other numbers: from here to there in so many seconds, so high in between; then it rests. */
interface Hopper {
  from: [x: number, z: number];
  to: [x: number, z: number];
  start: number;
  lasts: number;
  high: number;
  rest: number;
}

const onRing = (degrees: number, r: number): [number, number] => {
  const a = MathUtils.degToRad(degrees);
  return [POND.x + Math.cos(a) * r, POND.z + Math.sin(a) * r];
};
const degreesOf = ([x, z]: readonly [number, number]): number => (MathUtils.radToDeg(Math.atan2(z - POND.z, x - POND.x)) + 360) % 360;

export class Hoppers {
  readonly birds: Hopper[];
  private readonly rand = mulberry32(77);

  constructor(many: number) {
    const [low, high] = HOPPING.degrees;
    this.birds = Array.from({ length: many }, (_, i) => {
      const at = onRing(MathUtils.lerp(low, high, 0.3 + (0.45 * i) / many + 0.06 * this.rand()), MathUtils.lerp(...HOPPING.r, this.rand()));
      return { from: at, to: at, start: -1e9, lasts: 1, high: 0, rest: 0 };
    });
  }

  /** Where it is, and how high; `eye`: of the camera. `up`: it flies even if nobody comes. */
  at(i: number, seconds: number, eye: Vector3, out: Vector3, up = false): { flying: boolean; done: number } {
    const bird = this.birds[i]!;
    let done = (seconds - bird.start) / bird.lasts;
    const scared = eye.y < LOW_EYE_M && Math.hypot(eye.x - bird.to[0], eye.z - bird.to[1]) < SCARED_M;
    if (done >= 1 && (scared || up || seconds > bird.start + bird.lasts + bird.rest)) {
      Object.assign(bird, this.next(bird.to, seconds, scared ? eye : null, up));
      done = 0;
    }
    const s = MathUtils.clamp(done, 0, 1);
    const flying = bird.high > 1 && s < 1;
    const k = flying ? MathUtils.smoothstep(s, 0, 1) : s;
    out.set(MathUtils.lerp(bird.from[0], bird.to[0], k), ISLAND_Y + 4 * bird.high * s * (1 - s), MathUtils.lerp(bird.from[1], bird.to[1], k));
    return { flying, done: s };
  }

  private next(at: [number, number], start: number, from: Vector3 | null, up: boolean): Hopper {
    const [low, high] = HOPPING.degrees;
    const now = degreesOf(at);
    const r = MathUtils.lerp(...HOPPING.r, this.rand());
    if (from || up || this.rand() < 0.03) {
      // Away from who comes, or to where there is more room.
      const side = from ? Math.sign(now - degreesOf([from.x, from.z])) || 1 : now > (low + high) / 2 ? -1 : 1;
      const turn = 16 + 14 * this.rand();
      const there = now + side * turn;
      const to = onRing(there < low || there > high ? now - side * turn : there, r);
      const far = Math.hypot(to[0] - at[0], to[1] - at[1]);
      return { from: at, to, start, lasts: 1.6 + far / 6, high: 2 + 2 * this.rand(), rest: 1 + 2 * this.rand() };
    }
    const step = 0.12 + 0.2 * this.rand();
    const turn = 2 * Math.PI * this.rand();
    const to: [number, number] = [at[0] + Math.cos(turn) * step, at[1] + Math.sin(turn) * step];
    const away = Math.hypot(to[0] - POND.x, to[1] - POND.z);
    const inside = away > HOPPING.r[0] && away < HOPPING.r[1] && degreesOf(to) > low && degreesOf(to) < high;
    return { from: at, to: inside ? to : at, start, lasts: 0.2, high: inside ? 0.05 : 0, rest: 0.25 + 2.2 * this.rand() ** 2 };
  }
}

/** One plane in each stretch of time, at a moment of its own: so the next one comes after two to four minutes. */
const SLOT_S = 180;
const LATE_S = 60;
/** The page opens so far into the first stretch: its plane is in the start view half a minute later. */
const EARLY_S = 105;
/** It passes the station in the north-east, low enough to be in the picture of who looks along the street: overhead nobody would ever see it. `gone`: from here to there it fades out, so that it never comes or goes at once. */
const PLANE = { high: 1100, speed: 95, reach: 5650, beside: 2400, aside: 450, gone: [4500, 6000] } as const;
/** From the south-east to the north-west. */
const COURSE = new Vector3(Math.SQRT1_2, 0, -Math.SQRT1_2);
/** It is drawn so far off, behind all buildings, and as small as it would be where it is: the camera sees no farther than 2 km. */
const DRAWN_M = 1200;

/** Where the plane is, seen from the station, and which way it flies (1: to the north-west); null between two of them. */
export function planeAt(seconds: number, out: Vector3): 1 | -1 | null {
  const now = seconds + EARLY_S;
  const slot = Math.floor(now / SLOT_S);
  for (const n of [slot, slot - 1]) {
    const rand = mulberry32(n + 9001);
    const along = (now - n * SLOT_S - LATE_S * rand()) * PLANE.speed - PLANE.reach;
    if (along < -PLANE.reach || along > PLANE.reach) continue;
    const way = rand() < 0.5 ? 1 : -1;
    const aside = PLANE.beside + (2 * rand() - 1) * PLANE.aside;
    out.copy(COURSE).multiplyScalar(way * along);
    out.x -= COURSE.z * aside;
    out.z += COURSE.x * aside;
    out.y = PLANE.high;
    return way;
  }
  return null;
}

/** Its body in rings from the head to the tail: how far along, how high its middle is, half its height, half its width, and how light it is. */
const BODY: readonly (readonly [along: number, middle: number, high: number, wide: number, shade: number])[] = [
  [0.44, 0.115, 0.035, 0.03, 0.75],
  [0.37, 0.125, 0.065, 0.055, 0.7],
  [0.29, 0.1, 0.06, 0.055, 0.6],
  [0.15, 0.035, 0.11, 0.1, 0.95],
  [-0.05, 0.015, 0.105, 0.1, 1.15],
  [-0.24, 0.03, 0.055, 0.055, 1.1],
  [-0.34, 0.035, 0.015, 0.045, 0.9],
];
const SIDES = 6;
/** Of a wing: where a corner is when it is open, where when it lies along the body, how far along the wing, and how light. */
const WING: readonly (readonly [open: P3, folded: P3, along: number, shade: number])[] = [
  [[0.24, 0.07, 0.05], [0.2, 0.1, 0.07], 0.05, 1.1],
  [[-0.16, 0.07, 0.05], [-0.12, 0.105, 0.075], 0.05, 1],
  [[0.3, 0.07, 0.48], [0.17, 0, 0.115], 0.48, 1],
  [[-0.1, 0.07, 0.46], [-0.14, 0, 0.108], 0.46, 0.75],
  [[0.02, 0.07, 1], [-0.5, 0.05, 0.03], 1, 0.5],
];
/** How long its legs are, from the middle of the body. */
const LEG = 0.27;

/** About as long as 1, its beak at +x. `wing`: how far along its wing a corner lies, below zero on the legs; `folded`: where it is when the bird stands. For the shader that beats the wings. */
function bird(): BufferGeometry {
  const [position, folded, normal, color, wing, index] = Array.from({ length: 6 }, (): number[] => []) as [number[], number[], number[], number[], number[], number[]];
  const corner = (at: P3, rest: P3, out: P3, [r, g, b]: P3, along: number): number => {
    position.push(...at);
    folded.push(...rest);
    normal.push(...out);
    color.push(r, g, b);
    return wing.push(along) - 1;
  };
  const grey = (shade: number): P3 => [shade, shade, shade];
  const beak = corner([0.53, 0.095, 0], [0.53, 0.095, 0], [1, 0, 0], grey(0.35), 0);
  const rings = BODY.map(([x, y, high, wide, shade]) =>
    Array.from({ length: SIDES }, (_, i) => {
      const a = (2 * Math.PI * i) / SIDES;
      const at: P3 = [x, y + high * Math.cos(a), wide * Math.sin(a)];
      return corner(at, at, [0, Math.cos(a), Math.sin(a)], grey(shade * (1 - 0.12 * Math.cos(a))), 0);
    }),
  );
  for (let i = 0; i < SIDES; i++) {
    const j = (i + 1) % SIDES;
    index.push(beak, rings[0]![i]!, rings[0]![j]!);
    for (let k = 1; k < rings.length; k++) {
      const [near, far] = [rings[k - 1]!, rings[k]!];
      index.push(near[i]!, far[i]!, near[j]!, near[j]!, far[i]!, far[j]!);
    }
  }
  const tail = ([[-0.3, 0.04, 0], [-0.63, 0.03, -0.1], [-0.63, 0.03, 0.1]] as const).map((at) => corner(at, [at[0], at[1], at[2] * 0.45], [0, 1, 0], grey(0.65), 0));
  index.push(...tail);
  for (const s of [-1, 1]) {
    // What faces upwards or outwards on its right side goes the other way round on its left.
    const faces = (...of: number[]): unknown => index.push(...(s > 0 ? of : of.reverse()));
    const [front, back, elbow, bend, tip] = WING.map(([[x, y, z], [fx, fy, fz], along, shade]) => corner([x, y, z * s], [fx, fy, fz * s], [0, 1, 0], grey(shade), along)) as [number, number, number, number, number];
    faces(front, back, elbow, back, bend, elbow, elbow, bend, tip);
    const foot = ([[-0.012, -0.05], [0.012, -0.05], [0.012, -LEG], [-0.012, -LEG], [0.07, -LEG]] as const).map(([x, y]) => corner([x, y, 0.045 * s], [x, y, 0.045 * s], [0, 0, s], [1.5, 0.62, 0.52], -1));
    faces(foot[0]!, foot[2]!, foot[1]!, foot[0]!, foot[3]!, foot[2]!);
    const toe = corner([0.07, -LEG, 0.075 * s], [0.07, -LEG, 0.075 * s], [0, 1, 0], [1.5, 0.62, 0.52], -1);
    faces(foot[3]!, toe, foot[4]!);
  }
  const geometry = new BufferGeometry();
  for (const [name, list, size] of [['position', position, 3], ['folded', folded, 3], ['normal', normal, 3], ['color', color, 3], ['wing', wing, 1]] as const) geometry.setAttribute(name, new Float32BufferAttribute(list, size));
  return geometry.setIndex(index);
}

/** `beat` holds beats a second, where in it this bird is, how far its wings swing, and how far they are open. One that stands is pitched by the third of them instead, on its legs. */
function feathers(time: { value: number }): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms['time'] = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', 'attribute float wing;\nattribute vec3 folded;\nattribute vec4 beat;\nuniform float time;\n#include <common>')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nif (wing > 0.0) objectNormal = normalize(mix(vec3(0.0, 0.5, sign(position.z)), objectNormal, beat.w));')
      .replace(
        '#include <begin_vertex>',
        `vec3 transformed = mix(folded, position, beat.w);
        if (wing > 0.0) {
          float turn = 6.2832 * fract(beat.x * time + beat.y);
          // The tip comes after the rest.
          float lift = beat.w * beat.z * (sin(turn) * min(wing, 0.48) + 1.3 * sin(turn - 0.9) * max(0.0, wing - 0.48));
          transformed.y += lift;
          transformed.z *= 1.0 - 0.3 * abs(lift);
        }
        float pitch = beat.z * (1.0 - beat.w);
        if (wing < 0.0) transformed.y *= 1.0 - beat.w;
        else transformed.xy = mat2(cos(pitch), sin(pitch), -sin(pitch), cos(pitch)) * transformed.xy;`,
      );
  };
  return material;
}

/** An airliner from far below: a tube, swept wings with an engine under each, a tail. White, with nothing written on it. Its nose is at +x, metres. */
function airliner(): BufferGeometry {
  const s = new Solid();
  const [white, grey, dark] = ['#E9EBEC', '#C3C8CC', '#7C848B'];
  s.tube([-12, 0, 0], [13, 0, 0], 2, 2, 10, white).tube([13, 0, 0], [18.6, -0.4, 0], 2, 0.5, 10, white).tube([-12, 0, 0], [-19, 1, 0], 2, 0.35, 10, white);
  for (const z of [-1, 1]) {
    const wing = (a: P3, b: P3, c: P3, d: P3): unknown => (z < 0 ? s.quad(a, b, c, d, grey, [0, 1, 0]) : s.quad(d, c, b, a, grey, [0, 1, 0]));
    wing([4.5, -0.8, 1.6 * z], [-4.6, 0.7, 17.4 * z], [-6.4, 0.7, 17.4 * z], [-4.5, -0.8, 1.6 * z]);
    wing([-13.6, 0.9, 0.8 * z], [-17.8, 1.2, 6.4 * z], [-19.2, 1.2, 6.4 * z], [-17.6, 0.9, 0.8 * z]);
    s.tube([-0.6, -1.9, 5.8 * z], [4, -1.9, 5.8 * z], 0.9, 1.15, 8, dark);
  }
  s.quad([-12.5, 1.6, 0], [-17.6, 7.6, 0], [-19.8, 7.6, 0], [-18, 1.4, 0], white, [0, 0, 1]);
  return s.geometry();
}
/** Its lamps, on the left wing tip, on the right one, and white under the body and at the tail. */
const LAMPS: readonly (readonly [P3, string])[] = [[[-5.5, 0.7, -17.4], '#FF2A1C'], [[-5.5, 0.7, 17.4], '#22E060'], [[0, -2.2, 0], '#FFFFFF'], [[-19.4, 1.2, 0], '#FFFFFF']];
/** Which of them blink: so many times in 1.2 s, and when. */
const blinks = (i: number, seconds: number): boolean => i < 2 || (seconds + 0.22 * i) % 1.2 < 0.09;

/** Seconds between the moments from which a bird's way and its bend are read. */
const AHEAD_S = 0.08;

export interface Flyers {
  group: Group;
  /** `seconds`: null where people ask for less motion, who get neither birds nor a plane. `night`: 0 by day to 1. */
  move(seconds: number | null, minute: number, night: number, camera: Camera): void;
  dispose(): void;
}

/** `light`: for a phone, with about half of the birds. */
export function flyers(light: boolean): Flyers {
  const few = light ? 1 : 0;
  const rand = mulberry32(31);
  const own = (): P3 => [2 * rand() - 1, 2 * rand() - 1, 2 * rand() - 1];
  const flock = FLOCKS.flatMap(({ many }, n) => Array.from({ length: many[few] }, () => ({ n, own: own() })));
  const singles = SINGLE.many[few];
  const hoppers = new Hoppers(HOPPING.many[few]);
  const total = flock.length + singles + hoppers.birds.length;

  const time = { value: 0 };
  const geometry = bird();
  const beat = new InstancedBufferAttribute(new Float32Array(total * 4), 4).setUsage(DynamicDrawUsage);
  geometry.setAttribute('beat', beat);
  const birds = new InstancedMesh(geometry, feathers(time), total);
  birds.name = 'birds';
  birds.instanceMatrix.setUsage(DynamicDrawUsage);
  birds.frustumCulled = false;
  for (let i = 0; i < total; i++) {
    const kind = i < flock.length ? 'flock' : i < flock.length + singles ? 'single' : 'hopping';
    birds.setColorAt(i, new Color(COLOURS[kind]).multiplyScalar(0.8 + 0.4 * rand()));
    // Whole beats in an hour, after which the clock of the shader begins anew.
    beat.setXYZW(i, (kind === 'flock' ? 4 : 7) + Math.round(rand() * 100) / 100, rand(), 0, 1);
  }

  const gone = { value: 1 };
  const plate = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide, fog: false });
  endInSky(plate, gone);
  const plane = new Mesh(airliner(), plate);
  plane.name = 'plane';
  const lampAt = new BufferGeometry();
  lampAt.setAttribute('position', new Float32BufferAttribute(LAMPS.flatMap(([at]) => [...at]), 3));
  const lampColor = new Float32BufferAttribute(new Float32Array(LAMPS.length * 3), 3).setUsage(DynamicDrawUsage);
  lampAt.setAttribute('color', lampColor);
  const lamps = new Points(lampAt, new PointsMaterial({ size: 3, sizeAttenuation: false, vertexColors: true, fog: false, transparent: true, depthWrite: false, blending: AdditiveBlending }));
  lamps.name = 'plane-lamps';
  const colors = LAMPS.map(([, c]) => new Color(c));

  const group = new Group();
  group.name = 'flyers';
  for (const mesh of [birds, plane, lamps]) {
    mesh.raycast = () => {};
    mesh.frustumCulled = false;
    group.add(mesh);
  }

  const [eye, at, soon, later, front, right, up] = Array.from({ length: 7 }, () => new Vector3()) as [Vector3, Vector3, Vector3, Vector3, Vector3, Vector3, Vector3];
  const place = birds.instanceMatrix.array;
  /** From where it is and will be in two moments: it looks where it flies, and leans into the bend. */
  const put = (i: number, size: number, level: boolean, nod = 0): void => {
    front.subVectors(soon, at);
    const step = front.length();
    if (step < 1e-6) front.set(1, 0, 0);
    else front.divideScalar(step);
    if (level) front.setY(nod).normalize();
    right.set(-front.z, 0, front.x).normalize();
    up.crossVectors(right, front);
    if (!level) {
      later.sub(soon).normalize();
      const lean = MathUtils.clamp((step / AHEAD_S) * ((front.x * later.z - front.z * later.x) / AHEAD_S) / 9.8, -0.9, 0.9);
      const [c, s] = [Math.cos(lean), Math.sin(lean)];
      later.copy(right).multiplyScalar(c).addScaledVector(up, -s);
      up.multiplyScalar(c).addScaledVector(right, s);
      right.copy(later);
    }
    place.set([front.x * size, front.y * size, front.z * size, 0, up.x * size, up.y * size, up.z * size, 0, right.x * size, right.y * size, right.z * size, 0, at.x, at.y, at.z, 1], i * 16);
  };
  const heading = hoppers.birds.map(() => rand() * 2 * Math.PI);
  const size = new Float32Array(total);
  let last = NaN;

  const moveBirds = (seconds: number, there: number): void => {
    time.value = seconds % 3600;
    // At once in the first picture and after a pause; else each comes and goes in a second and a half, on the wing.
    const step = Number.isNaN(last) || seconds < last || seconds - last > 5 ? 1 : (seconds - last) / 1.5;
    last = seconds;
    birds.visible = false;
    for (let i = 0; i < total; i++) {
      const n = i - flock.length;
      const wanted = i < Math.round(there * total) ? 1 : 0;
      const sits = step < 1 && n >= singles && size[i] !== wanted && !hoppers.at(n - singles, seconds, eye, at, true).flying;
      if (!sits) size[i] = MathUtils.clamp(size[i]! + (wanted ? step : -step), 0, 1);
      let [swing, open, long] = [0, 1, 0];
      if (size[i]! === 0) long = 0;
      else if (n < 0) {
        const { n: which, own } = flock[i]!;
        flockAt(which, own, seconds, at);
        flockAt(which, own, seconds + AHEAD_S, soon);
        flockAt(which, own, seconds + 2 * AHEAD_S, later);
        long = LONG.flock;
        // They glide now and then, all of a flock at about the same time.
        swing = 0.12 + 0.75 * MathUtils.smoothstep(Math.sin(seconds * 0.8 + which + own[1]), -0.75, -0.2);
        put(i, long * size[i]!, false);
      } else if (n < singles) {
        if (singleAt(n, seconds, at) && singleAt(n, seconds + AHEAD_S, soon) && singleAt(n, seconds + 2 * AHEAD_S, later)) {
          long = LONG.single;
          swing = 0.85;
          put(i, long * size[i]!, false);
        }
      } else {
        const k = n - singles;
        const { flying, done } = hoppers.at(k, seconds, eye, at);
        const { from, to } = hoppers.birds[k]!;
        if (from[0] !== to[0]) heading[k] = Math.atan2(to[1] - from[1], to[0] - from[0]);
        soon.copy(at).add(later.set(Math.cos(heading[k]!), 0, Math.sin(heading[k]!)));
        long = LONG.hopping;
        open = flying ? Math.min(1, 8 * done, 8 * (1 - done)) : 0;
        // It holds itself upright and pecks now and then.
        const peck = (seconds * 0.45 + k * 0.37) % 1;
        swing = flying ? 0.95 : 0.4 - (peck < 0.2 ? Math.sin((Math.PI * peck) / 0.2) : 0);
        at.y += LEG * long;
        put(i, long * size[i]!, true, flying ? 0.5 - done : 0);
      }
      if (long === 0) place.fill(0, i * 16, i * 16 + 15);
      else birds.visible = true;
      beat.setZ(i, swing);
      beat.setW(i, open);
    }
    birds.instanceMatrix.needsUpdate = beat.needsUpdate = true;
  };

  const movePlane = (seconds: number, night: number): void => {
    const way = planeAt(seconds, at);
    plane.visible = way !== null && night < 0.8;
    lamps.visible = way !== null && night > 0.2;
    if (way === null) return;
    at.sub(eye);
    const far = at.length();
    gone.value = 0.85 * (1 - MathUtils.smoothstep(far, ...PLANE.gone));
    const scale = DRAWN_M / far;
    for (const mesh of [plane, lamps]) {
      mesh.position.copy(at).multiplyScalar(scale).add(eye);
      mesh.scale.setScalar(scale);
      mesh.rotation.y = Math.atan2(-COURSE.z * way, COURSE.x * way);
    }
    // Far off they drown in the light over the city.
    if (lamps.visible) colors.forEach((c, i) => c.toArray(lampColor.array, 3 * i));
    if (lamps.visible) for (let i = 0; i < LAMPS.length; i++) for (let k = 0; k < 3; k++) lampColor.array[3 * i + k]! *= blinks(i, seconds) ? 1.5 * gone.value ** 0.5 : 0;
    lampColor.needsUpdate = true;
  };

  return {
    group,
    move(seconds, minute, night, camera) {
      group.visible = seconds !== null;
      if (seconds === null) return;
      group.worldToLocal(eye.setFromMatrixPosition(camera.matrixWorld));
      moveBirds(seconds, birdsAt(minute));
      movePlane(seconds, night);
    },
    dispose() {
      for (const mesh of [birds, plane, lamps]) {
        mesh.geometry.dispose();
        (mesh.material as MeshLambertMaterial).dispose();
      }
      birds.dispose();
    },
  };
}
