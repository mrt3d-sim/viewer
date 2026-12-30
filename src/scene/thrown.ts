import { Color, CustomBlending, DynamicDrawUsage, Frustum, InstancedInterleavedBuffer, InstancedMesh, InterleavedBufferAttribute, Matrix4, PlaneGeometry, ShadowMaterial, Sphere, SrcColorFactor, Vector3, ZeroFactor, type BufferAttribute, type Camera, type InterleavedBuffer, type IUniform, type Object3D } from 'three';
import type { Joints } from '../world/gait';

/**
 * Towards the light that throws the shadows, and how bright the ground is without it, by colour, against how bright it is with it. `Lighting.tsx` sets both.
 * In the station it comes from straight above and nothing is darker without it: there one sees only the dark spot under what stands.
 * For what hangs in the air on the street: that light itself, and what comes from all sides.
 */
export const thrownBy = { from: { value: new Vector3(0, 1, 0) }, shade: { value: new Color(1, 1, 1) }, sun: { value: new Color() }, around: { value: new Color() } } satisfies Record<string, IUniform>;

/** Over the ground, metres: under the soles, and over the paint of the road. */
const LIFT = 0.012;
/** So many times as long as a thing is high its shadow gets at most: that of a sun 11 degrees up. Lower down it is faint, and mostly behind a house. */
export const LONGEST = 5;
/** So far round what is given as the foot of a thing the ground may be darker. */
const ROUND = 0.5;

const GROUND = /* glsl */ `
  uniform vec3 from;
  varying vec3 vFrom;
  varying vec2 vGround;
  /** As much ground as can be darker under a thing that is so long and wide (halves) and so high. */
  vec3 ground(vec2 foot, float high) {
    vec3 way = from * mat3(instanceMatrix);
    vFrom = way / max(length(way), 0.000001);
    vec2 lean = -vFrom.xz / max(vFrom.y, 0.02);
    float far = min(length(lean), ${LONGEST.toFixed(1)}) * high;
    vec2 along = far > 0.01 ? normalize(lean) : vec2(1.0, 0.0);
    vec2 across = vec2(-along.y, along.x);
    vec2 size = vec2(dot(abs(along), foot), dot(abs(across), foot)) + ${ROUND.toFixed(1)};
    vGround = along * (position.x > 0.0 ? far + size.x : -size.x) + across * position.z * size.y;
    return vec3(vGround.x, ${LIFT}, vGround.y);
  }`;

const LEFT = /* glsl */ `
  uniform vec3 shade;
  varying vec3 vFrom;
  varying vec2 vGround;
  /** What is left of the light where a thing hides so much of the sun and so much of the sky: as dark as in the maps of the sun, and no darker where those have shade already. */
  vec3 left(float sun, float sky, float high) {
    sun *= 1.0 - smoothstep(0.7, 1.0, length(vGround) / (${LONGEST.toFixed(1)} * high));
    vec3 direct = (1.0 - shade) * sunShadow();
    return (direct * (1.0 - sun) + shade * (1.0 - sky)) / (direct + shade);
  }`;

/** A box from a height over the ground to its top: its middle along the thing, half its length and half its width. */
type Box = readonly [middle: number, long: number, wide: number, top: number];
/** What stands between the ground and the sun, its front to +x. */
export interface Caster {
  low: Box;
  /** On that, narrower: a cabin, or who rides. */
  high?: Box;
  /** Metres of air under it. */
  under: number;
  /** How much of the light it holds back: a bicycle lets half of it through. */
  dense?: number;
}

const THING = /* glsl */ `
  varying vec4 vLow;
  varying vec4 vHigh;
  varying vec4 vMore;
  /** The farther outside of two edges, but round where they meet, so wide: nothing that moves here has the corners of a box. */
  float rounded(float a, float b, float wide) {
    float near = max(wide - abs(a - b), 0.0);
    return max(a, b) + 0.25 * near * near / wide;
  }
  /** What a box throws is its foot, drawn along the ground from its lower edge to its top: softer, the higher up the light passes that is missing here. */
  float hides(vec4 box, float under) {
    vec2 lean = -vFrom.xz / max(vFrom.y, 0.02);
    vec2 at = vGround - vec2(box.x, 0.0);
    vec2 off = abs(at - 0.5 * (under + box.w) * lean) - box.yz - 0.5 * (box.w - under) * abs(lean);
    vec2 across = vec2(-lean.y, lean.x) / max(length(lean), 0.0001);
    float side = dot(across, across) > 0.5 ? abs(dot(across, at)) - dot(abs(across), box.yz) : -1.0;
    float high = clamp(dot(at, lean) / max(dot(lean, lean), 0.0001), 0.0, box.w);
    float soft = 0.025 + 0.02 * high * length(vec3(lean, 1.0));
    float wide = min(0.6, 1.4 * min(box.y, box.z));
    return 1.0 - smoothstep(-soft, soft, rounded(rounded(off.x, off.y, wide), side, wide));
  }
  vec3 thrown() {
    vec2 off = abs(vGround - vec2(vLow.x, 0.0)) - vLow.yz;
    float away = length(max(off, 0.0)) + min(max(off.x, off.y), 0.0);
    // Under something narrow the dark is narrow too.
    float wide = min(0.45, 0.1 + 0.5 * vLow.z);
    return left(vMore.y * max(hides(vLow, vMore.x), vHigh.w > 0.0 ? hides(vHigh, vLow.w) : 0.0), vMore.y * 0.8 * (1.0 - smoothstep(-0.8 * wide, wide, away)), max(vLow.w, vHigh.w));
  }`;

/** Of a pose (`POSE_SIZE` numbers, as `Bodies` bends the figures by it) the limbs again, as sticks: near enough for a shadow, and it walks. */
const PERSON = /* glsl */ `
  varying vec4 vLegs;
  varying vec4 vArms;
  varying vec4 vBody;
  varying vec4 vMore;
  varying vec4 vJoints;
  uniform bool sunny;
  /** How much of the sun a stick from a to b, so thick, hides here: softer, the farther off it is. */
  float hides(vec3 a, vec3 b, float thick) {
    vec3 at = a - vec3(vGround.x, 0.0, vGround.y);
    vec3 way = b - a;
    float along = dot(way, vFrom);
    vec3 off = at + way * clamp((along * dot(at, vFrom) - dot(way, at)) / max(dot(way, way) - along * along, 0.0001), 0.0, 1.0);
    float far = dot(off, vFrom);
    float soft = 0.018 + 0.016 * far;
    return 1.0 - smoothstep(-soft, soft, sqrt(max(dot(off, off) - far * far, 0.0)) - thick);
  }
  vec3 down(float angle) { return vec3(0.0, -cos(angle), sin(angle)); }
  /** Turned to its side about a joint. */
  void spread(inout vec3 p, vec2 joint, float angle) { p.xy = joint + vec2((joint.y - p.y) * sin(angle) + (p.x - joint.x) * cos(angle), (p.y - joint.y) * cos(angle) + (p.x - joint.x) * sin(angle)); }
  void leaned(inout vec3 p) { p.yz = vec2(vJoints.x + (p.y - vJoints.x) * cos(vBody.x) - p.z * sin(vBody.x), (p.y - vJoints.x) * sin(vBody.x) + p.z * cos(vBody.x)); }
  vec3 thrown() {
    vec3 moved = vec3(vMore.y, vMore.x, vMore.z);
    float sun = 0.0;
    float sky = 0.62 + 0.38 * smoothstep(0.05, 0.55, length((vGround - moved.xz) * vec2(1.0, 1.15)));
    for (int i = 0; i < 2; i++) {
      float side = i == 0 ? 1.0 : -1.0;
      vec2 leg = i == 0 ? vLegs.xy : vLegs.zw;
      vec2 arm = i == 0 ? vArms.xy : vArms.zw;
      vec3 hip = vec3(side * 0.08, vJoints.x, 0.0);
      vec3 knee = hip + (vJoints.x - vJoints.y) * down(leg.x);
      vec3 foot = knee + (vJoints.y - 0.05) * down(leg.x - leg.y);
      float out_ = side * (i == 0 ? vBody.y : vBody.z);
      spread(knee, hip.xy, out_);
      spread(foot, hip.xy, out_);
      vec2 under = vGround - foot.xz - moved.xz - vec2(0.0, 0.05);
      sky *= 1.0 - 0.6 * exp(-dot(under, under) / 0.024) * clamp(1.0 - 6.0 * (foot.y + moved.y - 0.05), 0.0, 1.0);
      if (!sunny) continue;
      vec3 toe = foot + vec3(0.0, -0.01, 0.15);
      sun = max(sun, max(hides(hip + moved, knee + moved, 0.078), max(hides(knee + moved, foot + moved, 0.055), hides(foot + moved, toe + moved, 0.045))));
      vec3 shoulder = vec3(side * 0.17, vJoints.z, 0.0);
      vec3 elbow = shoulder + (vJoints.z - vJoints.w) * down(arm.x);
      vec3 hand = elbow + 0.3 * down(arm.x + arm.y);
      spread(elbow, shoulder.xy, side * vBody.w);
      spread(hand, shoulder.xy, side * vBody.w);
      vec3 waist = vec3(side * 0.075, vJoints.x - 0.04, 0.0);
      vec3 chest = vec3(side * 0.095, vJoints.z - 0.06, 0.0);
      leaned(shoulder);
      leaned(elbow);
      leaned(hand);
      leaned(chest);
      sun = max(sun, max(max(hides(shoulder + moved, elbow + moved, 0.05), hides(elbow + moved, hand + moved, 0.042)), hides(waist + moved, chest + moved, 0.105)));
    }
    if (sunny) {
      vec3 head = vec3(0.0, vJoints.z + 0.19, 0.015);
      leaned(head);
      sun = max(sun, max(hides(head + moved, head + moved + vec3(0.0, 0.03, 0.0), 0.1), hides(head + moved, head + moved - vec3(0.0, 0.15, 0.0), 0.055)));
    }
    return left(sun, 1.0 - sky, vJoints.z + 0.3);
  }`;

/**
 * `names`: of the four numbers each that every one has; the last of `more` is how far it is still away. `foot` and `high`: in GLSL, half its length and width, and its height. `sunny`: whether
 * it throws a shadow, or lies in a map of the sun and only darkens the ground under it. That is multiplied, so what lies there keeps its colours.
 */
function patches(name: string, most: number, names: readonly string[], foot: string, high: string, code: string, sunny = true): { mesh: InstancedMesh; own: InstancedInterleavedBuffer } {
  const material = new ShadowMaterial({ blending: CustomBlending, blendSrc: ZeroFactor, blendDst: SrcColorFactor, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
  const varying = (of: string): string => `v${of[0]!.toUpperCase()}${of.slice(1)}`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, thrownBy, { sunny: { value: sunny } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${names.map((n) => `attribute vec4 ${n};\nvarying vec4 ${varying(n)};`).join('\n')}\n${GROUND}`)
      .replace('#include <begin_vertex>', `${names.map((n) => `${varying(n)} = ${n};`).join('\n')}\nvec3 transformed = ground(${foot}, ${high});`);
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${LEFT}${code}\nvoid main() {`)
      .replace(/gl_FragColor = .*;/, 'gl_FragColor = vec4(mix(vec3(1.0), thrown(), opacity * (1.0 - vMore.w)), 1.0);')
      // The haze before it is not darker.
      .replace('#include <fog_fragment>', '#ifdef USE_FOG\ngl_FragColor.rgb = mix(vec3(1.0), gl_FragColor.rgb, exp(-fogDensity * fogDensity * vFogDepth * vFogDepth));\n#endif');
  };
  material.customProgramCacheKey = () => names.join();
  const geometry = new PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const own = new InstancedInterleavedBuffer(new Float32Array(most * 4 * names.length), 4 * names.length);
  own.setUsage(DynamicDrawUsage);
  names.forEach((n, i) => geometry.setAttribute(n, new InterleavedBufferAttribute(own, 4, i * 4)));
  const mesh = new InstancedMesh(geometry, material, most);
  mesh.name = name;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.count = 0;
  mesh.frustumCulled = false;
  // After the ground, which they darken, and before who stands on it, whose soles they would hide.
  mesh.renderOrder = -0.33;
  mesh.raycast = () => {};
  return { mesh, own };
}

/** To the graphics chip goes what this frame has filled, not the room for everybody. */
export function sendUsed(mesh: InstancedMesh, own: BufferAttribute | InterleavedBuffer): void {
  mesh.visible = mesh.count > 0;
  for (const buffer of [mesh.instanceMatrix, own]) {
    buffer.clearUpdateRanges();
    buffer.addUpdateRange(0, (mesh.count * buffer.array.length) / buffer.count);
    buffer.needsUpdate = true;
  }
}

/** The shadows of things that move, which no map of the sun holds, and the dark under them. One draw; filled anew for each frame. */
export class ThingShades {
  readonly mesh: InstancedMesh;
  private readonly own: InstancedInterleavedBuffer;

  constructor(name: string, most: number) {
    ({ mesh: this.mesh, own: this.own } = patches(name, most, ['low', 'high', 'more'], 'abs(vec2(low.x, 0.0)) + max(low.yz, high.yz + vec2(abs(high.x - low.x), 0.0))', 'max(low.w, high.w)', THING));
  }

  /** `place`: sixteen numbers of the matrix of the thing. */
  add(place: ArrayLike<number>, { low, high = [0, 0, 0, 0], under, dense = 1 }: Caster): void {
    const n = this.mesh.count++;
    (this.mesh.instanceMatrix.array as Float32Array).set(place, n * 16);
    (this.own.array as Float32Array).set([...low, ...high, under, dense, 0, 0], n * 12);
  }

  send(): void {
    sendUsed(this.mesh, this.own);
  }
}

/** The same for people, of whom one sees in the shadow how they walk. `place`: with the front to +z. `sunny` as in `patches`. */
export class PeopleShades {
  readonly mesh: InstancedMesh;
  private readonly own: InstancedInterleavedBuffer;

  constructor(name: string, most: number, sunny = true) {
    ({ mesh: this.mesh, own: this.own } = patches(name, most, ['legs', 'arms', 'body', 'more', 'joints'], 'vec2(0.2) + abs(more.yz)', 'joints.z + 0.35 + max(more.x, 0.0)', PERSON, sunny));
  }

  /** `pose` as `poseRow` has it; `ahead`: metres that the body sits before its place; `away`: how much of it is not there. */
  add(place: ArrayLike<number>, pose: ArrayLike<number>, { hip, knee, shoulder, elbow }: Joints, ahead = 0, away = 0): void {
    const n = this.mesh.count++;
    (this.mesh.instanceMatrix.array as Float32Array).set(place, n * 16);
    const own = this.own.array as Float32Array;
    own.set(pose, n * 20);
    own.set([ahead, away, hip, knee, shoulder, elbow], n * 20 + 14);
  }

  /** All after the first `first` have come in so far, from 0 to 1. */
  come(first: number, there: number): void {
    for (let n = first; n < this.mesh.count; n++) this.own.array[n * 20 + 15] = 1 - there;
    this.send();
  }

  send(): void {
    sendUsed(this.mesh, this.own);
  }
}

/** The middle of somebody over his soles. */
const HIGH_M = 0.9;
/** Whom the camera sees: also who is just out of the picture, for as long as his shadow lies in it. That is long while the sun is low. */
export class Sight {
  readonly eye = new Vector3();
  private readonly frustum = new Frustum();
  private readonly matrix = new Matrix4();
  private readonly ball = new Sphere();
  /** From somebody to the middle of what he throws, and how far that is along the ground. */
  private readonly lean = new Vector3();
  private reach = 0;

  /** `group`: all places are given in its frame. */
  look(camera: Camera, group: Object3D): void {
    camera.updateMatrixWorld();
    group.updateWorldMatrix(true, false);
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(group.matrixWorld));
    group.worldToLocal(this.eye.setFromMatrixPosition(camera.matrixWorld));
    const { x: east, y: up, z: south } = thrownBy.from.value;
    const flat = Math.hypot(east, south);
    const half = Math.min(HIGH_M / Math.max(up, 0.02), (LONGEST * HIGH_M) / (flat || 1));
    this.lean.set(-east * half, HIGH_M, -south * half);
    this.reach = flat * half;
  }

  /** `tall`: so many times as high as a person; `half`: so many metres longer to each side. */
  has(x: number, y: number, z: number, tall = 1, half = 0): boolean {
    this.ball.center.copy(this.lean).multiplyScalar(tall);
    this.ball.center.x += x;
    this.ball.center.y += y;
    this.ball.center.z += z;
    this.ball.radius = 1.6 + this.reach * tall + half;
    return this.frustum.intersectsSphere(this.ball);
  }

  /** Metres from the eye. */
  far(x: number, y: number, z: number): number {
    return Math.hypot(x - this.eye.x, y + HIGH_M - this.eye.y, z - this.eye.z);
  }
}
