import { Color, DynamicDrawUsage, Group, InstancedInterleavedBuffer, InstancedMesh, InterleavedBufferAttribute, MathUtils, NoBlending, type Camera, type Material, type Object3D } from 'three';
import type { StationFacilityId } from '../assets/facilityIds';
import { CROWD_IDS, type CrowdId } from '../assets/manifest';
import type { FacilityId, Platform } from '../contracts/types';
import type { Spot } from '../obstacles/obstacles';
import { CAR } from '../obstacles/trainObstacles';
import { cutawayActive, cutPlane, DOWNSTAIRS, drawnOn, outdoorsActive } from '../scene/cutaway';
import { openFor, openLanes } from '../scene/gateLanes';
import { roadOver } from '../scene/Ground';
import { CONCOURSE_Y, FACILITY_LAYOUT, facilityRect, inRect, PLATFORM_EDGE, PLATFORM_HEIGHT, PLATFORM_Y, STREET_Y, TRACK_Z } from '../scene/layout';
import { meshPart, type MeshPart } from '../scene/meshPart';
import { skyUniforms } from '../scene/skyLook';
import { PeopleShades, sendUsed, Sight } from '../scene/thrown';
import { nextFrame } from '../scene/warmUp';
import { trainsNow } from '../trains/Trains';
import type { RoadNow } from '../world/carFree';
import { BENT, canWalk, jointsOf, LOOKS } from '../world/figures';
import { CLIMB, cycle, DESCEND, lookUp, POSE_SIZE, SHORT_STEPS, stepping, WALK, type Gait, type Joints } from '../world/gait';
import { crowdLod } from './crowdMath';
import { CUT_M, JOURNEYS } from './journeys';
import { alive, LIVING, painted, PARTS } from './living';
import { Passers, type Timed } from './passers';
import { PHONE } from './platformLife';
import { FADE_M, Platforms, TALL_M } from './platforms';
import { ROW, ROW_S, rowAt, walkOf } from './walk';

/** Numbers of each one in its mesh beside the matrix, four each: the pose; how much of him walks, the place that his habits come from, how much of him is there; the tint of his shirt, and how far he holds up his phone. */
const OWN = ['legs', 'arms', 'body', 'own', 'tint'] as const;
const OWN_SIZE = 4 * OWN.length;

/** A figure from its file, as those who wait (`living.ts`), but it can walk: from one to the other it changes softly. */
function walkingMaterial(id: CrowdId, source: Material): Material {
  const { belt, neck, pack, scarf } = LOOKS[id];
  const material = Object.assign(source.clone(), { transparent: true, blending: NoBlending, forceSinglePass: true });
  const uniforms = {
    skyTime: skyUniforms.skyTime,
    phones: { value: 1 },
    neck: { value: neck },
    // Its lower edge and its upper one, and whether a pack hides its back.
    shirt: { value: [belt, scarf ? 1.2 : neck, pack ? 1 : 0] },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${LIVING}\n${BENT}\nattribute vec4 own;\nattribute vec4 tint;\nuniform float neck;\nvarying vec4 vTint;`)
      .replace(
        '#include <beginnormal_vertex>',
        `float who = habit(own.yz), phone = tint.a * onPhone(who, own.yz);
        vPhone = max(0.0, ${PARTS}.x - 8.0);
        vRest = position;
        vTint = vec4(tint.rgb, own.w);
        vec3 objectNormal = normalize(mix(living(normal, position, 0.0, who, phone), bent(normal, neck, 0.0), own.x));`,
      )
      // He takes it out of a pocket, and puts it back there.
      .replace('#include <begin_vertex>', `vec3 transformed = ${PARTS}.x > 8.5 && phone < 0.1 ? vec3(0.0) : mix(living(position, position, 1.0, who, phone), bent(position, neck, 1.0), own.x);`);
    painted(shader, LOOKS[id]);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 shirt;\nvarying vec4 vTint;')
      // Who comes or goes does so grain by grain: mixed with what is behind him one would see his back through his front.
      .replace(
        '#include <map_fragment>',
        `if (vTint.a < 1.0 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) >= vTint.a) discard;
        #include <map_fragment>
        float cloth = step(shirt.x, vRest.y) * step(vRest.y, shirt.y) * (1.0 - shirt.z * step(vRest.z, -0.125));
        // In the opening of a collar one sees skin; elsewhere that colour is a seam.
        cloth *= 1.0 - vBare * smoothstep(1.3, 1.65, diffuseColor.r / max(diffuseColor.g, 0.001));`,
      )
      .replace('#include <roughnessmap_fragment>', 'diffuseColor.rgb *= mix(vec3(1.0), vTint.rgb, vArm > 0.5 ? 1.0 - bare : cloth);\n#include <roughnessmap_fragment>');
  };
  material.customProgramCacheKey = () => 'walking';
  return material;
}

/** Everybody with the same body in one of its sizes. Filled anew for each frame. */
class Walking {
  readonly mesh: InstancedMesh;
  private readonly own: InstancedInterleavedBuffer;

  constructor(id: CrowdId, part: MeshPart, private readonly most: number) {
    const geometry = alive(part, LOOKS[id]).geometry.clone();
    this.own = new InstancedInterleavedBuffer(new Float32Array(most * OWN_SIZE), OWN_SIZE);
    this.own.setUsage(DynamicDrawUsage);
    OWN.forEach((name, i) => geometry.setAttribute(name, new InterleavedBufferAttribute(this.own, 4, i * 4)));
    this.mesh = new InstancedMesh(geometry, walkingMaterial(id, part.material), most);
    // Not the name of those who stand: a phone loads the finest figure once one of them is near.
    this.mesh.name = `walking-${id}`;
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -0.32;
    this.mesh.raycast = () => {};
    this.mesh.count = 0;
  }

  add(matrix: ArrayLike<number>, pose: Float32Array, walks: number, [hx, hz]: Spot, there: number, tint: Color, phone: number): void {
    if (this.mesh.count === this.most) return;
    const n = this.mesh.count++;
    (this.mesh.instanceMatrix.array as Float32Array).set(matrix, n * 16);
    const own = this.own.array as Float32Array;
    const at = n * OWN_SIZE;
    for (let i = 0; i < 12; i++) own[at + i] = pose[i]!;
    own[at + 12] = walks;
    own[at + 13] = hx;
    own[at + 14] = hz;
    own[at + 15] = there;
    tint.toArray(own, at + 16);
    own[at + 19] = phone;
  }

  send(): void {
    sendUsed(this.mesh, this.own);
  }
}

/** On an escalator that stands: a foot on every other of its steps, which are 0.4 m long (`climb` in walk.ts has the phases). */
const STOPPED: Gait = { ...CLIMB, stride: 0.8, ahead: (0.8 * WALK.ahead) / WALK.stride, slope: Math.tan(Math.PI / 6) };
/** A few heights, so that everybody's steps are as long as his way says. */
const SIZES = [0.96, 1, 1.04] as const;
/** Their shirts are light: over them lies one of these (by eye). */
const TINTS = ['#FFFFFF', '#8FAECB', '#D9A9A0', '#7F9A86', '#4F6484', '#CFAE62', '#94505A', '#6A6779', '#E4D8C4', '#7DB0AE'].map((c) => new Color(c));
/** Steps so small are the most that somebody makes who all but stands: under it he stands. */
const SMALL = 0.4;
/** An escalator stops under somebody: he goes on on foot after so many seconds. */
const STEPS_OFF_S = 0.4;
/** Nobody walks through a camera: from so far off he is there, and from so near not at all. */
const NEAR_EYE = [0.35, 0.8] as const;
/** So many seconds somebody takes to come at the beginning of his way, and to go at its end: from the hall one sees as far down the stairs as that. */
const ENDS_S = 1;
/** So many are on their way over both platforms, stand there since they have got off, and are in the trains, with every place in these taken: no more than a quarter of them has the same body in the same size. */
const PLATFORM_MOST = 900;
/** Between two pictures the platforms are looked at for so long, before anybody walks there. */
const LOOK_MS = 6;

const ESCALATORS = (Object.keys(FACILITY_LAYOUT) as StationFacilityId[]).filter((id) => FACILITY_LAYOUT[id].kind === 'escalator').map((id) => ({ id, rect: facilityRect(id) }));
const HIJAB = CROWD_IDS.indexOf('crowd-hijab');
const tintOf = (any: number): Color => TINTS[Math.floor(MathUtils.euclideanModulo(any, 1) * TINTS.length)]!;

/** A cycle in the measures of somebody who is so tall. */
const cycleOf = (joints: Joints, gait: Gait, tall: number): Float32Array => {
  const own: Gait = { ...gait, stride: gait.stride / tall, ahead: gait.ahead / tall, lift: gait.lift / tall };
  return cycle((phase) => stepping(joints, own, phase));
};

export interface Walkers {
  group: Group;
  /** From now on they have these bodies: the finest size of a figure comes later. */
  refine(figures: Record<CrowdId, Object3D[]>): void;
  /** `seconds`: of the page, null for people who ask for less motion. `shut`: the station is closed. `out`: what is out of service. `come`: how far all of them have come in, 0 to 1. `waiting`: so many wait on the platforms. */
  move(seconds: number | null, now: RoadNow, shut: boolean, out: ReadonlySet<FacilityId>, camera: Camera, come: number, waiting: readonly Platform[]): void;
  dispose(): void;
}

/**
 * Those who walk along (`journeys.ts`), over the pavements and through the hall: decoration, not data. And those who come to a platform, get on a train and out of it (`platforms.ts`):
 * so many wait there as the messages say. Without the parts of the bodies in the files nobody walks.
 */
export async function walkers(figures: Record<CrowdId, Object3D[]>, light: boolean, next: () => Promise<void> = nextFrame): Promise<Walkers | null> {
  if (!CROWD_IDS.every((id) => figures[id].map(meshPart).every(canWalk))) return null;
  const ways: Timed[] = [];
  for (const { way, ...rest } of Object.values(JOURNEYS)) {
    ways.push({ ...rest, ...walkOf(way) });
    await next();
  }
  const passers = new Passers(ways, light);
  // On a way each figure comes after the five others.
  const most = ways.reduce((sum, { takes, every }) => sum + Math.ceil((Math.ceil(takes / every) + 1) / CROWD_IDS.length), PLATFORM_MOST / 4);
  const platforms = new Platforms(light);
  await next();
  while (!platforms.life.prepare(LOOK_MS)) await next();
  const group = new Group();
  group.name = 'walkers';
  const made = new Map<Object3D, Walking>();
  const bodyOf = (id: CrowdId, root: Object3D): Walking => {
    const body = made.get(root) ?? new Walking(id, meshPart(root), most);
    made.set(root, body);
    return body;
  };
  let bodies: Walking[][] = [];
  const refine = (from: typeof figures): void => {
    bodies = CROWD_IDS.map((id) => from[id].map((root) => bodyOf(id, root)));
    for (const { mesh } of bodies.flat()) group.add(mesh);
  };
  refine(figures);
  const joints = CROWD_IDS.map((id) => jointsOf(meshPart(figures[id][1]!).geometry));
  const cycles = joints.map((j, figure) => SIZES.map((tall) => [figure === HIJAB ? SHORT_STEPS : WALK, CLIMB, DESCEND, STOPPED].map((gait) => cycleOf(j, gait, tall)) as [Float32Array, Float32Array, Float32Array, Float32Array]));
  const shades = new PeopleShades('walkers-shades', passers.slots + PLATFORM_MOST);
  shades.mesh.receiveShadow = true;
  group.add(shades.mesh);

  /** Of each place in the timetable: how far he who stood on an escalator has begun to climb it, since it stopped. */
  const climbs = new Float32Array(passers.slots);
  const [row, pose, other, place] = [new Float32Array(ROW), new Float32Array(POSE_SIZE), new Float32Array(POSE_SIZE), new Float32Array(16)];
  place[15] = 1;
  const sight = new Sight();
  /** How far he whom `row` has has begun to climb an escalator that has stopped; `was`: a `step` before. */
  const climbing = (was: number, step: number, out: ReadonlySet<FacilityId>): number => {
    const stands = row[7]! < 0.05 && row[8]! > 0 && ESCALATORS.some(({ id, rect }) => out.has(id) && inRect(rect, row[0]!, row[2]!));
    return MathUtils.clamp(was + (stands ? step : -step), 0, 1);
  };
  /** One more in this picture, where and how `row` has him. `phone`: how far he holds it up. `seen`: how much of him is there. */
  const add = (figure: number, tall: number, home: Spot, tint: Color, climbs: number, phone: number, seen: number): void => {
    const [x, y, z, dx, dz, , , , steep] = row as unknown as [number, number, number, number, number, number, number, number, number];
    const { eye } = sight;
    if (eye.y > y - 0.3 && eye.y < y + 2.3) seen *= MathUtils.smoothstep(Math.hypot(x - eye.x, z - eye.z), ...NEAR_EYE);
    if (seen <= 0) return;
    const table = cycles[figure]![MathUtils.clamp(Math.round((tall - SIZES[0]) / (SIZES[1] - SIZES[0])), 0, 2)]!;
    const rides = row[7]! < 0.05 && steep > 0;
    const steps = rides ? climbs : row[7]!;
    const phase = row[figure === HIJAB ? 6 : 5]!;
    lookUp(table[0], phase, pose);
    if (steep) {
      lookUp(table[rides ? 3 : steep > 0 ? 1 : 2], phase, other);
      for (let k = 0; k < POSE_SIZE; k++) pose[k] = MathUtils.lerp(pose[k]!, other[k]!, Math.abs(steep));
    }
    for (let k = 0; k < POSE_SIZE; k++) pose[k]! *= steps;
    place[0] = place[10] = dz * tall;
    place[8] = dx * tall;
    place[2] = -place[8];
    place[5] = tall;
    place[12] = x;
    place[13] = y + pose[12]! * tall;
    place[14] = z;
    bodies[figure]![crowdLod(sight.far(x, y, z))]!.add(place, pose, Math.min(1, steps / SMALL), home, seen, tint, phone);
    place[13] = y;
    shades.add(place, pose, joints[figure]!, 0, 1 - seen);
  };
  let last = NaN;
  return {
    group,
    refine,
    move(seconds, now, shut, out, camera, come, waiting) {
      const step = seconds === null ? 1 : MathUtils.clamp((seconds - last) / STEPS_OFF_S, 0, 1) || 0;
      last = seconds ?? NaN;
      passers.update(seconds, now, shut, out);
      openLanes.clear();
      for (const body of made.values()) body.mesh.count = 0;
      shades.mesh.count = 0;
      const [outside, open] = [outdoorsActive(), cutawayActive()];
      const street = roadOver.value && !open;
      const top = Math.min(STREET_Y - 1, cutPlane.constant - TALL_M);
      sight.look(camera, group);
      const { eye } = sight;
      platforms.update(seconds, now, shut, out, waiting, eye);
      // From the platform one looks up its stairs, higher than the place where their ways end.
      const hall = drawnOn(DOWNSTAIRS) && (open || eye.y > PLATFORM_HEIGHT);
      for (const { way, n, slot, since, there } of passers.now) {
        rowAt(ways[way]!, since, row);
        const [x, y, z, dx] = row as unknown as [number, number, number, number];
        if (Math.abs(y - CONCOURSE_Y) < 0.1) openFor(x, z, dx);
        climbs[slot] = climbing(climbs[slot]!, step, out);
        if (!(y > STREET_Y - 1 ? street : hall) || !sight.has(x, y, z)) continue;
        const chance = MathUtils.euclideanModulo(n * 0.754877 + way * 0.56984, 1);
        const stairs = open ? MathUtils.smoothstep(y, CUT_M, CUT_M + FADE_M) * (1 - MathUtils.smoothstep(y, top - FADE_M, top)) : 1;
        const ends = seconds === null ? 1 : Math.min(since, ways[way]!.takes - since) / ENDS_S;
        const figure = MathUtils.euclideanModulo(n + 2 * way, CROWD_IDS.length);
        add(figure, SIZES[Math.floor(chance * SIZES.length)]!, [chance * 90, chance * 37], tintOf(chance * 31), climbs[slot]!, 0, there * come * stairs * MathUtils.clamp(ends, 0, 1));
      }
      const inTrain = Math.abs(Math.abs(eye.z) - TRACK_Z[2]) < CAR.side && eye.y > PLATFORM_Y && eye.y < CAR.roof;
      for (const goer of platforms.life.going) {
        const { who, walk, start, stood, waits, rides, fades } = goer;
        const since = seconds! - start * ROW_S;
        if (since < 0 && !stood) continue;
        rowAt(walk, since, row);
        if (Math.abs(row[2]!) > PLATFORM_EDGE) {
          // One looks into a train by its doors only.
          const train = trainsNow[row[2]! < 0 ? 1 : 2];
          if (!train || !(train.open || inTrain)) continue;
          row[0]! += train.x;
        }
        const [x, y, z] = row as unknown as [number, number, number];
        goer.climbs = climbing(goer.climbs ?? 0, step, out);
        if (!sight.has(x, y, z)) continue;
        const left = walk.takes - since;
        const ends = fades ? (fades > 0 ? since : left) / walk.takes : Math.min(stood ? 1 : since / ENDS_S, waits || rides ? 1 : left / ENDS_S);
        const phone = who.other ? 0 : fades ? 1 : (stood ? -since : waits ? -left : 0) / (PHONE * ROW_S);
        const stairs = 1 - MathUtils.smoothstep(y, platforms.top - FADE_M, platforms.top);
        add(who.figure, who.tall, who.home, who.other ? tintOf(who.home[0]) : TINTS[0]!, goer.climbs, MathUtils.clamp(phone, 0, 1), platforms.there * come * stairs * MathUtils.clamp(ends, 0, 1));
      }
      for (const body of made.values()) {
        // As for those who stand: outside the houses throw their shade on them, and in the station the map is too coarse for a face.
        body.mesh.receiveShadow = outside;
        body.send();
      }
      shades.send();
    },
    dispose() {
      openLanes.clear();
      platforms.dispose();
      for (const mesh of [...made.values()].map((body) => body.mesh).concat(shades.mesh)) {
        mesh.geometry.dispose();
        (mesh.material as Material).dispose();
        mesh.dispose();
      }
    },
  };
}
