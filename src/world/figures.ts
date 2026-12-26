import { BufferGeometry, Color, DynamicDrawUsage, Float32BufferAttribute, InstancedInterleavedBuffer, InstancedMesh, InterleavedBufferAttribute, MeshStandardMaterial, Vector3, type BufferAttribute, type InterleavedBuffer, type IUniform } from 'three';
import type { CrowdId } from '../assets/manifest';
import type { MeshPart } from '../scene/meshPart';
import type { Joints } from './gait';

/** What a person of the street wears. `style`: with shorts, or with a vest over the shirt. `helmet`: 0 for none, else one of `HELMETS`. */
export interface Dress {
  shirt: Color;
  style: 0 | 1 | 2;
  trousers: Color;
  helmet: 0 | 1 | 2 | 3;
}
const HELMETS = ['#22262B', '#D9DADB', '#8E2B2B'] as const;
const VEST = '#E3742C';
export const SKIN = '#D6906A';
const EYE = '#2A1C14';

/**
 * Where which colour is on the resting figure, in metres over its soles: people in the street have no picture on them, so that each can have a
 * shirt of its own. Measured on the figures of `assets` (`dist/props/crowd-*`).
 */
interface Look {
  /** Hair above the first height, and behind the second one (metres to the front) above the third. */
  hair: readonly [number, number, number];
  neck: number;
  /** Lower edges of the shirt, of its sleeves and of the trousers. */
  belt: number;
  sleeve: number;
  cuff: number;
  /** Upper edge of the shoes. */
  shoe: number;
  /** To each side of the nose, and how high. */
  eyes: readonly [number, number];
  hairColor: string;
  shoeColor: string;
  /** The face is no wider than this to each side: hair falls beside it, or a scarf goes round it. */
  face?: number;
  pack?: string;
  /** Over the hair and the shoulders, in its colour. */
  scarf?: boolean;
  /** An open shirt shows this much of a white one under it, to each side. */
  open?: number;
}
export const LOOKS: Record<CrowdId, Look> = {
  'crowd-office': { hair: [1.65, -0.02, 1.52], neck: 1.42, belt: 0.975, sleeve: 0.865, cuff: 0.1, shoe: 0.1, eyes: [0.04, 1.59], hairColor: '#22211F', shoeColor: '#1F2023' },
  'crowd-hijab': { hair: [1.53, 0.03, 1.2], neck: 1.33, belt: 0.225, sleeve: 0.79, cuff: 0.11, shoe: 0.055, eyes: [0.04, 1.45], hairColor: '#8E8C89', shoeColor: '#6D6664', face: 0.075, scarf: true },
  'crowd-student': { hair: [1.565, -0.02, 1.44], neck: 1.31, belt: 0.757, sleeve: 1.05, cuff: 0.15, shoe: 0.115, eyes: [0.05, 1.49], hairColor: '#3A3634', shoeColor: '#57534F', pack: '#3C3835' },
  'crowd-elder': { hair: [1.52, -0.01, 1.42], neck: 1.27, belt: 0.8, sleeve: 0.92, cuff: 0.09, shoe: 0.09, eyes: [0.045, 1.44], hairColor: '#8A867C', shoeColor: '#3D3531' },
  'crowd-casual': { hair: [1.585, -0.02, 1.45], neck: 1.36, belt: 0.8, sleeve: 1.03, cuff: 0.13, shoe: 0.13, eyes: [0.048, 1.54], hairColor: '#2E2622', shoeColor: '#A9A59C', pack: '#3B3330', open: 0.065 },
  'crowd-woman-casual': { hair: [1.525, 0, 1.31], neck: 1.3, belt: 0.932, sleeve: 0.93, cuff: 0.13, shoe: 0.052, eyes: [0.038, 1.455], hairColor: '#26221E', shoeColor: '#2A2622', face: 0.068 },
};

/** Numbers of each person in its mesh beside the matrix, four each. */
const OWN = ['legs', 'arms', 'body', 'shirt', 'wear'] as const;
const OWN_SIZE = 4 * OWN.length;

/** `_PART` of the figure files: the part of the body (0 trunk, 1 thigh, 2 shin, 3 upper arm, 4 forearm on the left, 5 to 8 on the right), then in centimetres the joint it hangs on, the next one, the hip. */
const PARTS = '_part';

const BEND = /* glsl */ `
attribute vec4 ${PARTS};
attribute vec4 legs;
attribute vec4 arms;
attribute vec4 body;
attribute vec4 shirt;
attribute vec4 wear;
uniform vec3 hair;
uniform vec2 head;
varying vec3 vRest;
varying float vArm;
varying vec4 vShirt;
varying vec4 vWear;
vec2 turned(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(p.x * c + p.y * s, p.y * c - p.x * s); }
void swing(inout vec3 p, float joint, float a) { p.yz = turned(p.yz - vec2(joint, 0.0), a) + vec2(joint, 0.0); }
void spread(inout vec3 p, vec2 joint, float a) { p.xy = turned(p.xy - joint, -a) + joint; }
// The place of a corner (point 1) or its normal (point 0) once the body is bent.
vec3 bent(vec3 p, float point) {
  float side = ${PARTS}.x > 4.5 ? -1.0 : 1.0;
  float limb = side < 0.0 ? ${PARTS}.x - 4.0 : ${PARTS}.x;
  vec3 at = ${PARTS}.yzw * 0.01 * point;
  float share = 1.0;
  if (limb < 0.5) {
    // A helmet: the hair as a smooth dome round the head.
    if (wear.a > 0.5 && position.y > head.y - 0.06 && (position.y > hair.x - 0.03 || position.z < hair.y + 0.02)) {
      vec3 middle = vec3(0.0, head.y, 0.0);
      vec3 out_ = normalize(position - middle);
      p = mix(out_, middle + out_ * vec3(0.14, 0.16, 0.155), point);
    }
    // The head looks ahead, however far the body leans.
    if (position.y > head.x) swing(p, at.y, 0.8 * body.x);
    share = clamp((position.y - ${PARTS}.w * 0.01 + 0.05) / 0.15, 0.0, 1.0);
  } else if (limb < 2.5) {
    vec3 leg = side < 0.0 ? vec3(legs.zw, body.z) : vec3(legs.xy, body.y);
    if (limb > 1.5) swing(p, at.y, -leg.y);
    swing(p, at.x, leg.x);
    spread(p, vec2(side * 0.08 * point, at.x), side * leg.z);
    share = 0.0;
  } else {
    vec2 arm = side < 0.0 ? arms.zw : arms.xy;
    if (limb > 3.5) swing(p, at.y, arm.y);
    swing(p, at.x, arm.x);
    spread(p, vec2(side * 0.155 * point, at.x), side * body.w);
  }
  swing(p, at.z, -body.x * share);
  return p;
}`;

const DRESS = /* glsl */ `
uniform vec3 hair;
uniform vec2 head;
uniform vec4 edges;
uniform vec4 extra;
uniform vec2 eyes;
uniform vec3 hairColor;
uniform vec3 shoeColor;
uniform vec3 packColor;
uniform vec3 skin;
uniform vec3 eyeColor;
uniform vec3 vest;
uniform vec3 helmets[3];
varying vec3 vRest;
varying float vArm;
varying vec4 vShirt;
varying vec4 vWear;
vec3 dressed() {
  float wide = abs(vRest.x), y = vRest.y, z = vRest.z;
  if (vArm > 0.5) return y > edges.y ? vShirt.rgb : skin;
  bool pack = extra.x > 0.5 && extra.x < 1.5, scarf = extra.x > 1.5;
  if (pack && z < -0.125 && y < head.x + 0.05) return packColor;
  // Beside the neck the shoulders are as high as its lower end.
  if (scarf ? y > 1.2 : y > head.x + 0.07 || (y > head.x && wide < 0.085)) {
    bool helmet = vWear.a > 0.5;
    bool face = y < hair.x - (helmet ? 0.025 : 0.0) && (z > hair.y || (!scarf && y < hair.z)) && (z < 0.0 || wide < extra.y) && (!scarf || y > head.x);
    if (!face) return helmet && y > head.y - 0.06 ? helmets[int(vWear.a + 0.5) - 1] : hairColor;
    return z > 0.0 && distance(vec2(wide, y), eyes) < 0.012 ? eyeColor : skin;
  }
  if (y > edges.x) {
    if (vShirt.a > 1.5) return abs(y - 1.12) < 0.03 ? vec3(0.72) : vest;
    return z > 0.0 && wide < extra.z ? vec3(0.6) : vShirt.rgb;
  }
  float cuff = vShirt.a > 0.5 && vShirt.a < 1.5 ? extra.w : edges.z;
  return y > cuff ? vWear.rgb : y > edges.w ? skin : shoeColor;
}`;

function figureMaterial(look: Look, joints: Joints, opacity: IUniform<number>): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ roughness: 0.9, transparent: true });
  const uniforms = {
    come: opacity,
    hair: { value: look.hair },
    head: { value: [look.neck, look.eyes[1]] },
    edges: { value: [look.belt, look.sleeve, look.cuff, look.shoe] },
    extra: { value: [look.scarf ? 2 : look.pack ? 1 : 0, look.face ?? 1, look.open ?? 0, joints.knee + 0.05] },
    eyes: { value: look.eyes },
    helmets: { value: HELMETS.map((c) => new Color(c)) },
    ...Object.fromEntries(([['hairColor', look.hairColor], ['shoeColor', look.shoeColor], ['packColor', look.pack ?? SKIN], ['skin', SKIN], ['eyeColor', EYE], ['vest', VEST]] as const).map(([name, color]) => [name, { value: new Color(color) }])),
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${BEND}`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(bent(normal, 0.0));')
      .replace('#include <begin_vertex>', `vec3 transformed = bent(position, 1.0);
        vRest = position;
        vArm = mod(${PARTS}.x - 1.0, 4.0) > 1.5 && ${PARTS}.x > 0.5 ? 1.0 : 0.0;
        vShirt = shirt;
        vWear = wear;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `uniform float come;\n#include <common>\n${DRESS}`)
      .replace('#include <color_fragment>', 'diffuseColor = vec4(dressed(), come);');
  };
  return material;
}

/** In metres, standing on 0 and looking to +z, as the shader bends it. */
function atRest({ geometry, matrix }: MeshPart): BufferGeometry {
  const { position, normal, [PARTS]: parts } = geometry.attributes as Record<string, BufferAttribute>;
  const v = new Vector3();
  const [at, facing] = [new Float32Array(position!.count * 3), new Float32Array(position!.count * 3)];
  for (let i = 0; i < position!.count; i++) {
    v.fromBufferAttribute(position!, i).applyMatrix4(matrix).toArray(at, i * 3);
    v.fromBufferAttribute(normal!, i).transformDirection(matrix).toArray(facing, i * 3);
  }
  return new BufferGeometry()
    .setAttribute('position', new Float32BufferAttribute(at, 3))
    .setAttribute('normal', new Float32BufferAttribute(facing, 3))
    .setAttribute(PARTS, parts!.clone())
    .setIndex(geometry.index!.clone());
}

/** Of a figure at rest, from its own file. */
export function jointsOf(geometry: BufferGeometry): Joints {
  const parts = geometry.getAttribute(PARTS);
  const row = (part: number): [number, number] => {
    for (let i = 0; i < parts.count; i++) if (parts.getX(i) === part) return [parts.getY(i) / 100, parts.getZ(i) / 100];
    throw new Error(`[viewer] a figure without part ${part}`);
  };
  const [[hip, knee], [shoulder, elbow]] = [row(1), row(3)];
  return { hip, knee, shoulder, elbow };
}

/** Files of before have no parts, and neither have the shapes that stand in for them: nobody walks then. */
export const canWalk = ({ geometry }: MeshPart): boolean => geometry.hasAttribute(PARTS);

/** To the graphics chip goes what this frame has filled, not the room for everybody. */
export function sendUsed(mesh: InstancedMesh, own: BufferAttribute | InterleavedBuffer): void {
  mesh.visible = mesh.count > 0;
  for (const buffer of [mesh.instanceMatrix, own]) {
    buffer.clearUpdateRanges();
    buffer.addUpdateRange(0, (mesh.count * buffer.array.length) / buffer.count);
    buffer.needsUpdate = true;
  }
}

/** Everybody with the same body, near ones or far ones. Filled anew for each frame. */
export class Bodies {
  readonly mesh: InstancedMesh;
  readonly joints: Joints;
  private readonly own: InstancedInterleavedBuffer;

  constructor(id: CrowdId, part: MeshPart, most: number, opacity: IUniform<number>) {
    const geometry = atRest(part);
    this.joints = jointsOf(geometry);
    this.own = new InstancedInterleavedBuffer(new Float32Array(most * OWN_SIZE), OWN_SIZE);
    this.own.setUsage(DynamicDrawUsage);
    OWN.forEach((name, i) => geometry.setAttribute(name, new InterleavedBufferAttribute(this.own, 4, i * 4)));
    this.mesh = new InstancedMesh(geometry, figureMaterial(LOOKS[id], this.joints, opacity), most);
    // Not the name of those in the station: a phone loads the finest figure once one of them is near.
    this.mesh.name = `walk-${id}`;
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  /** The place for the matrix of the next one (sixteen numbers); `pose` as in `poseRow`. */
  add(pose: Float32Array, { shirt, style, trousers, helmet }: Dress): { matrix: Float32Array; at: number } {
    const n = this.mesh.count++;
    const own = this.own.array as Float32Array;
    const at = n * OWN_SIZE;
    for (let i = 0; i < 12; i++) own[at + i] = pose[i]!;
    shirt.toArray(own, at + 12);
    own[at + 15] = style;
    trousers.toArray(own, at + 16);
    own[at + 19] = helmet;
    return { matrix: this.mesh.instanceMatrix.array as Float32Array, at: n * 16 };
  }

  send(): void {
    sendUsed(this.mesh, this.own);
  }
}
