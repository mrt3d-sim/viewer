import { Color, DynamicDrawUsage, Group, InstancedInterleavedBuffer, InstancedMesh, InterleavedBufferAttribute, MathUtils, NoBlending, type Camera, type Material, type Object3D } from 'three';
import type { StationFacilityId } from '../assets/facilityIds';
import { CROWD_IDS, type CrowdId } from '../assets/manifest';
import type { FacilityId } from '../contracts/types';
import { cutawayActive, cutPlane, DOWNSTAIRS, drawnOn, outdoorsActive } from '../scene/cutaway';
import { openFor, openLanes } from '../scene/gateLanes';
import { roadOver } from '../scene/Ground';
import { CONCOURSE_Y, FACILITY_LAYOUT, facilityRect, inRect, PLATFORM_HEIGHT, STREET_Y } from '../scene/layout';
import { meshPart, type MeshPart } from '../scene/meshPart';
import { skyUniforms } from '../scene/skyLook';
import { PeopleShades, sendUsed, Sight } from '../scene/thrown';
import { nextFrame } from '../scene/warmUp';
import type { RoadNow } from '../world/carFree';
import { BENT, canWalk, jointsOf, LOOKS } from '../world/figures';
import { CLIMB, cycle, DESCEND, lookUp, POSE_SIZE, SHORT_STEPS, stepping, WALK, type Gait, type Joints } from '../world/gait';
import { crowdLod } from './crowdMath';
import { CUT_M, JOURNEYS } from './journeys';
import { atRest, LIVING, painted } from './living';
import { Passers, type Timed } from './passers';
import { ROW, rowAt, walkOf } from './walk';

/** Numbers of each one in its mesh beside the matrix, four each: the pose; how much of him walks, his habits, how much of him is there; the tint of his shirt. */
const OWN = ['legs', 'arms', 'body', 'own', 'tint'] as const;
const OWN_SIZE = 4 * OWN.length;

/** A figure from its file, as those who wait (`living.ts`), but it can walk: from one to the other it changes softly. */
function walkingMaterial(id: CrowdId, source: Material): Material {
  const { belt, neck, pack, scarf } = LOOKS[id];
  const material = Object.assign(source.clone(), { transparent: true, blending: NoBlending, forceSinglePass: true });
  const uniforms = {
    skyTime: skyUniforms.skyTime,
    phones: { value: 0 },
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
        `vPhone = 0.0;
        vRest = position;
        vTint = vec4(tint.rgb, own.z);
        vec3 objectNormal = normalize(mix(living(normal, position, 0.0, own.y, 0.0), bent(normal, neck, 0.0), own.x));`,
      )
      .replace('#include <begin_vertex>', 'vec3 transformed = mix(living(position, position, 1.0, own.y, 0.0), bent(position, neck, 1.0), own.x);');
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

  constructor(id: CrowdId, part: MeshPart, most: number) {
    const geometry = atRest(part);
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

  add(matrix: ArrayLike<number>, pose: Float32Array, walks: number, habits: number, there: number, tint: Color): void {
    const n = this.mesh.count++;
    (this.mesh.instanceMatrix.array as Float32Array).set(matrix, n * 16);
    const own = this.own.array as Float32Array;
    const at = n * OWN_SIZE;
    for (let i = 0; i < 12; i++) own[at + i] = pose[i]!;
    own[at + 12] = walks;
    own[at + 13] = habits;
    own[at + 14] = there;
    tint.toArray(own, at + 16);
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
/** Seen from outside the station, whoever goes to another floor comes and goes over so many metres on the stairs, and before a cut slices him, who is as tall as this. */
const [FADE_M, TALL_M] = [0.9, 1.9];

const ESCALATORS = (Object.keys(FACILITY_LAYOUT) as StationFacilityId[]).filter((id) => FACILITY_LAYOUT[id].kind === 'escalator').map((id) => ({ id, rect: facilityRect(id) }));
const HIJAB = CROWD_IDS.indexOf('crowd-hijab');

/** A cycle in the measures of somebody who is so tall. */
const cycleOf = (joints: Joints, gait: Gait, tall: number): Float32Array => {
  const own: Gait = { ...gait, stride: gait.stride / tall, ahead: gait.ahead / tall, lift: gait.lift / tall };
  return cycle((phase) => stepping(joints, own, phase));
};

export interface Walkers {
  group: Group;
  /** From now on they have these bodies: the finest size of a figure comes later. */
  refine(figures: Record<CrowdId, Object3D[]>): void;
  /** `seconds`: of the page, null for people who ask for less motion. `shut`: the station is closed. `out`: what is out of service. `come`: how far all of them have come in, 0 to 1. */
  move(seconds: number | null, now: RoadNow, shut: boolean, out: ReadonlySet<FacilityId>, camera: Camera, come: number): void;
  dispose(): void;
}

/** Those who walk along (`journeys.ts`), over the pavements and through the hall: decoration, not data. Without the parts of the bodies in the files nobody does. */
export async function walkers(figures: Record<CrowdId, Object3D[]>, light: boolean, next: () => Promise<void> = nextFrame): Promise<Walkers | null> {
  if (!CROWD_IDS.every((id) => figures[id].map(meshPart).every(canWalk))) return null;
  const ways: Timed[] = [];
  for (const { way, ...rest } of Object.values(JOURNEYS)) {
    ways.push({ ...rest, ...walkOf(way) });
    await next();
  }
  const passers = new Passers(ways, light);
  // On a way each figure comes after the five others.
  const most = ways.reduce((sum, { takes, every }) => sum + Math.ceil((Math.ceil(takes / every) + 1) / CROWD_IDS.length), 0);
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
  const shades = new PeopleShades('walkers-shades', passers.slots);
  shades.mesh.receiveShadow = true;
  group.add(shades.mesh);

  /** Of each place in the timetable: how far he who stood on an escalator has begun to climb it, since it stopped. */
  const climbs = new Float32Array(passers.slots);
  const [row, pose, other, place] = [new Float32Array(ROW), new Float32Array(POSE_SIZE), new Float32Array(POSE_SIZE), new Float32Array(16)];
  place[15] = 1;
  const sight = new Sight();
  let last = NaN;
  return {
    group,
    refine,
    move(seconds, now, shut, out, camera, come) {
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
      // From the platform one looks up its stairs, higher than the place where their ways end.
      const hall = drawnOn(DOWNSTAIRS) && (open || eye.y > PLATFORM_HEIGHT);
      for (const { way, n, slot, since, there } of passers.now) {
        rowAt(ways[way]!, since, row);
        const [x, y, z, dx, dz, , , , steep] = row as unknown as [number, number, number, number, number, number, number, number, number];
        if (Math.abs(y - CONCOURSE_Y) < 0.1) openFor(x, z, dx);
        const rides = row[7]! < 0.05 && steep > 0;
        const stands = rides && ESCALATORS.some(({ id, rect }) => out.has(id) && inRect(rect, x, z));
        climbs[slot] = MathUtils.clamp(climbs[slot]! + (stands ? step : -step), 0, 1);
        if (!(y > STREET_Y - 1 ? street : hall) || !sight.has(x, y, z)) continue;
        const figure = MathUtils.euclideanModulo(n + 2 * way, CROWD_IDS.length);
        const chance = MathUtils.euclideanModulo(n * 0.754877 + way * 0.56984, 1);
        const size = Math.floor(chance * SIZES.length);
        const tall = SIZES[size]!;
        const table = cycles[figure]![size]!;
        const steps = rides ? climbs[slot]! : row[7]!;
        const phase = row[figure === HIJAB ? 6 : 5]!;
        lookUp(table[0], phase, pose);
        if (steep) {
          lookUp(table[rides ? 3 : steep > 0 ? 1 : 2], phase, other);
          for (let k = 0; k < POSE_SIZE; k++) pose[k] = MathUtils.lerp(pose[k]!, other[k]!, Math.abs(steep));
        }
        for (let k = 0; k < POSE_SIZE; k++) pose[k]! *= steps;
        const aside = Math.hypot(x - eye.x, z - eye.z);
        const near = eye.y > y - 0.3 && eye.y < y + 2.3 ? MathUtils.smoothstep(aside, ...NEAR_EYE) : 1;
        const stairs = open ? MathUtils.smoothstep(y, CUT_M, CUT_M + FADE_M) * (1 - MathUtils.smoothstep(y, top - FADE_M, top)) : 1;
        const ends = seconds === null ? 1 : MathUtils.clamp(Math.min(since, ways[way]!.takes - since) / ENDS_S, 0, 1);
        const seen = there * come * near * stairs * ends;
        if (seen <= 0) continue;
        place[0] = place[10] = dz * tall;
        place[8] = dx * tall;
        place[2] = -place[8];
        place[5] = tall;
        place[12] = x;
        place[13] = y + pose[12]! * tall;
        place[14] = z;
        bodies[figure]![crowdLod(sight.far(x, y, z))]!.add(place, pose, Math.min(1, steps / SMALL), MathUtils.euclideanModulo(chance * 97, 1), seen, TINTS[Math.floor(MathUtils.euclideanModulo(chance * 31, 1) * TINTS.length)]!);
        place[13] = y;
        shades.add(place, pose, joints[figure]!, 0, 1 - seen);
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
      for (const mesh of [...made.values()].map((body) => body.mesh).concat(shades.mesh)) {
        mesh.geometry.dispose();
        (mesh.material as Material).dispose();
        mesh.dispose();
      }
    },
  };
}
