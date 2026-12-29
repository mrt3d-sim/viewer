import { BoxGeometry, BufferGeometry, Float32BufferAttribute, Matrix4, Vector3, type BufferAttribute, type WebGLProgramParametersWithUniforms } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SECURITY_CHECKS } from '../scene/layout';
import type { MeshPart } from '../scene/meshPart';
import { skyUniforms } from '../scene/skyLook';

/** `_PART` of the figure files: the part of the body (0 trunk, 1 thigh, 2 shin, 3 upper arm, 4 forearm on the left, 5 to 8 on the right), then in centimetres the joint it hangs on, the next one, the hip. */
export const PARTS = '_part';
/** A phone in the right hand and its lit front, for `living` only. */
const [PHONE, SCREEN] = [9, 10];
/** In metres: as wide, long and thick, and the part of it that reaches out of the hand. */
const PHONE_M = [0.074, 0.152, 0.009, 0.085] as const;

/** What the shader mends on the picture of a figure, in metres over its soles. */
export interface Paint {
  /** Lower edge of the sleeves. */
  sleeve: number;
  /** To each side of the nose, and how high. */
  eyes: readonly [number, number];
  /** The picture has no eyes, or smeared ones. */
  faceless?: boolean;
  /** The picture has a hole on the front of the white shirt: its middle and half its size. */
  torn?: readonly [number, number, number, number];
}

/** A figure as its file has it, in metres, standing on 0 and looking to +z; its left is +x. */
export function atRest({ geometry, matrix }: MeshPart): BufferGeometry {
  const { position, normal, uv, [PARTS]: parts } = geometry.attributes as Record<string, BufferAttribute>;
  const v = new Vector3();
  const [at, facing] = [new Float32Array(position!.count * 3), new Float32Array(position!.count * 3)];
  for (let i = 0; i < position!.count; i++) {
    v.fromBufferAttribute(position!, i).applyMatrix4(matrix).toArray(at, i * 3);
    v.fromBufferAttribute(normal!, i).transformDirection(matrix).toArray(facing, i * 3);
  }
  const out = new BufferGeometry()
    .setAttribute('position', new Float32BufferAttribute(at, 3))
    .setAttribute('normal', new Float32BufferAttribute(facing, 3))
    .setIndex(geometry.index!.clone());
  if (parts) out.setAttribute(PARTS, parts.clone());
  return uv ? out.setAttribute('uv', uv.clone()) : out;
}

const plain = (geometry: BufferGeometry, name: string): Float32BufferAttribute => {
  const from = geometry.getAttribute(name);
  return new Float32BufferAttribute(Array.from({ length: from.count * from.itemSize }, (_, i) => from.getComponent(Math.floor(i / from.itemSize), i % from.itemSize)), from.itemSize);
};

/** With a phone in its right hand, which only shows on those who look at one. */
function withPhone(figure: BufferGeometry): BufferGeometry {
  const { position, [PARTS]: parts } = figure.attributes as Record<string, BufferAttribute>;
  const forearm = Array.from({ length: parts!.count }, (_, i) => i).filter((i) => parts!.getX(i) === 8);
  const low = Math.min(...forearm.map((i) => position!.getY(i)));
  const hand = forearm.filter((i) => position!.getY(i) < low + 0.1);
  const [wide, long, thick, out] = PHONE_M;
  const x = hand.reduce((sum, i) => sum + position!.getX(i), 0) / hand.length;
  // It lies before the fingers: with the forearm up, that is the side of the face.
  const phone = new BoxGeometry(wide, long, thick).translate(x, low - out + long / 2, Math.max(...hand.map((i) => position!.getZ(i))));
  const joints = [parts!.getY(forearm[0]!), parts!.getZ(forearm[0]!), parts!.getW(forearm[0]!)];
  const { normal } = phone.attributes;
  phone.setAttribute(PARTS, new Float32BufferAttribute(Array.from({ length: normal!.count }, (_, i) => [normal!.getZ(i) > 0.5 ? SCREEN : PHONE, ...joints]).flat(), 4));
  const names = ['position', 'normal', 'uv', PARTS];
  for (const geometry of [figure, phone]) for (const name of names) geometry.setAttribute(name, plain(geometry, name));
  return mergeGeometries([figure, phone]);
}

/** Before and after the checks nobody looks at a phone: the bags are on the belt. */
const AT_CHECKS = SECURITY_CHECKS.map(({ machine: { position: [x, , z] } }) => `step(4.5, distance(place, vec2(${x.toFixed(1)}, ${z.toFixed(1)})))`).join(' * ');

/**
 * Those who wait are never quite still: they breathe, shift their weight and turn their heads, and about a third look at a phone. Each has habits and a time of its own, from the place where it stands.
 * All of it is worked out by the graphics chip; the feet stay where they are, and so do the rings round them.
 */
export const LIVING = /* glsl */ `
attribute vec4 ${PARTS};
uniform float skyTime;
uniform float phones;
uniform vec3 look;
varying float vPhone;
varying float vBare;
varying float vArm;
varying vec3 vRest;
vec2 bow(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(p.x * c + p.y * s, p.y * c - p.x * s); }
float drift(float t) { return 0.6 * sin(t) + 0.4 * sin(t * 0.43 + 1.7); }
float habit(vec2 place) { return fract(sin(dot(floor(place * 50.0), vec2(12.9898, 78.233))) * 43758.5453); }
float onPhone(float who, vec2 place) { return phones * step(fract(who * 7.31), 0.34) * ${AT_CHECKS}; }
// v: a corner in metres (point 1) or the way it faces (point 0); at: the corner at rest.
vec3 living(vec3 v, vec3 at, float point, float who, float phone) {
  float limb = ${PARTS}.x > 8.5 ? 4.0 : ${PARTS}.x > 4.5 ? ${PARTS}.x - 4.0 : ${PARTS}.x;
  float side = ${PARTS}.x > 4.5 ? -1.0 : 1.0;
  vec3 joint = ${PARTS}.yzw * 0.01;
  float hip = joint.z;
  float t = skyTime;
  bool arm = limb > 2.5;
  // Skin shows from the collar up, at the ankles and under the sleeves.
  vArm = arm ? 1.0 : 0.0;
  vBare = limb < 0.5 ? step(joint.y - 0.1, at.y) : step(at.y, 0.16);
  if (arm) {
    // On the phone: one forearm up before the chest, the other one hanging.
    float up = side < 0.0 ? phone : 0.0;
    if (limb > 3.5) v.yz = bow(v.yz - vec2(joint.y, 0.0) * point, 0.12 + up * (1.72 + 0.03 * sin(t * 2.3 + who * 9.0))) + vec2(joint.y, 0.0) * point;
    v.yz = bow(v.yz - vec2(joint.x, 0.0) * point, 0.06 + 0.07 * drift(t * 0.95 + who * 31.0) + up * 0.36) + vec2(joint.x, 0.0) * point;
    v.x += up * 0.09 * point * (1.0 - smoothstep(joint.x - 0.45, joint.x, at.y));
  }
  // Now and then one looks somewhere else, and stays there for a while; who reads bends the head.
  float neck = limb < 0.5 ? smoothstep(joint.y - 0.01, joint.y + 0.07, at.y) : 0.0;
  float turn = drift(t * 0.62 + who * 61.0);
  float aside = (0.62 - 0.4 * phone) * sign(turn) * smoothstep(0.08, 0.4, abs(turn));
  v.yz = bow(v.yz - vec2(joint.y, 0.0) * point, -neck * (0.36 * phone + 0.05 * drift(t * 0.5 + who * 17.0))) + vec2(joint.y, 0.0) * point;
  v.xz = bow(v.xz, neck * aside);
  // The weight goes from one leg to the other, and the shoulders follow.
  float over = arm ? 1.0 : smoothstep(hip - 0.04, hip + 0.32, at.y);
  float weight = 0.55 * (fract(who * 3.77) - 0.5) + 0.7 * drift(t * 0.7 + who * 40.0);
  v.x += point * 0.034 * weight * clamp(at.y / max(hip, 0.1), 0.0, 1.0);
  v.xy += point * vec2(-(at.y - hip), 0.0) * 0.05 * weight * over;
  v.xz = bow(v.xz, over * (0.11 * drift(t * 0.55 + who * 23.0) + 0.3 * aside));
  float breath = sin(t * 1.5 + who * 6.28);
  v.z += point * 0.006 * breath * over * (1.0 - neck);
  v.y += point * 0.004 * breath * over;
  return v;
}`;

/**
 * On the pictures of the figures the skin is orange as on a toy: it gets one brown hue and is less bright, as light or dark as the picture has it. Where `look` has eyes (the first two of
 * its numbers) the shader paints them with brows and a mouth on plain skin; the third number is the lower edge of the sleeves.
 */
const PAINTED = /* glsl */ `float dull = 0.0, bare = vArm > 0.5 ? 1.0 - smoothstep(look.z - 0.012, look.z, vRest.y) : vBare;
{
  const vec3 BROWN = vec3(0.42, 0.2, 0.108);
  float skin = smoothstep(1.3, 1.65, diffuseColor.r / max(diffuseColor.g, 0.001)) * smoothstep(0.03, 0.1, diffuseColor.r);
  float light = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
  // Below the sleeves some pictures still have the white of the cloth.
  if (vArm > 0.5) { skin = max(skin, bare); light = max(light, 0.3 * bare); }
  light = mix(light, min(light, 0.42), bare);
  // Some of it lies along the seams of the clothes: there it is a fold.
  diffuseColor.rgb = mix(diffuseColor.rgb, light * mix(vec3(1.0), BROWN * 2.1, bare), skin);
  if (look.x > 0.0 && vRest.z > 0.03) {
    vec2 at = vec2(abs(vRest.x), vRest.y - look.y);
    float soft = fwidth(vRest.y) + 0.001;
    diffuseColor.rgb = mix(diffuseColor.rgb, BROWN, 1.0 - smoothstep(0.7, 1.0, length((at + vec2(0.0, 0.022)) / vec2(0.07, 0.09))));
    float dark = 1.0 - smoothstep(-soft, soft, (length((at - vec2(look.x, 0.0)) / vec2(0.0105, 0.0145)) - 1.0) * 0.012);
    float out_ = at.x - look.x;
    dark = max(dark, (1.0 - smoothstep(0.003, 0.003 + soft, abs(at.y - 0.031 + 9.0 * (out_ + 0.006) * (out_ + 0.006)))) * (1.0 - smoothstep(0.016, 0.016 + soft, abs(out_ - 0.003))));
    float mouth = (1.0 - smoothstep(0.0018, 0.0018 + soft, abs(at.y + 0.066 - 6.0 * at.x * at.x))) * (1.0 - smoothstep(0.02, 0.02 + soft, at.x));
    diffuseColor.rgb = mix(mix(diffuseColor.rgb, vec3(0.2, 0.06, 0.045), 0.8 * mouth), vec3(0.024, 0.012, 0.008), dark);
    dull = dark;
  }
}`;

/** The skin and the face of a figure, and the phone in its hand. */
export function painted(shader: WebGLProgramParametersWithUniforms, { sleeve, eyes, faceless, torn = [0, 0, 0, 0] }: Paint = { sleeve: 9, eyes: [0, 0] }): void {
  Object.assign(shader.uniforms, { look: { value: [...(faceless ? eyes : [0, 0]), sleeve] }, torn: { value: torn } });
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform vec3 look;\nuniform vec4 torn;\nvarying float vPhone;\nvarying float vBare;\nvarying float vArm;\nvarying vec3 vRest;')
    .replace('#include <map_fragment>', '#include <map_fragment>\nif (torn.z > 0.0 && vRest.z > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.71), 1.0 - smoothstep(0.7, 1.0, length((vRest.xy - torn.xy) / torn.zw)));')
    // Skin and cloth are matt, or they look like plastic; a phone is not, and in an eye no lamp of the ceiling is mirrored.
    .replace('#include <roughnessmap_fragment>', `${PAINTED}\n#include <roughnessmap_fragment>\nroughnessFactor = max(roughnessFactor, 0.85);\nif (vPhone > 0.5) { diffuseColor.rgb = vPhone > 1.5 ? vec3(0.55, 0.68, 0.8) : vec3(0.02); roughnessFactor = 0.35; }`)
    .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = max(metalnessFactor, dull);');
}

/** Lets a figure live, in its own material. `phones`: whether anybody has one. A copy of a material keeps its `look`, but not its life. Shapes that stand in for the figures have no parts and stay as they are. */
export function living(part: MeshPart, phones = true): MeshPart {
  const { geometry, material } = part;
  if (!geometry.hasAttribute(PARTS)) return part;
  const { onBeforeCompile } = material;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, gl) => {
    onBeforeCompile.call(material, shader, gl);
    Object.assign(shader.uniforms, { skyTime: skyUniforms.skyTime, phones: { value: phones ? 1 : 0 } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${LIVING}`)
      .replace(
        '#include <beginnormal_vertex>',
        `vec2 place = instanceMatrix[3].xz;
        float who = habit(place), phone = onPhone(who, place);
        vPhone = phone * max(0.0, ${PARTS}.x - 8.0);
        vRest = position;
        vec3 objectNormal = living(normal, position, 0.0, who, phone);`,
      )
      // Without one its corners lie in one point, and nothing is drawn.
      .replace('#include <begin_vertex>', `vec3 transformed = ${PARTS}.x > 8.5 && phone < 0.5 ? vec3(0.0) : living(position, position, 1.0, who, phone);`);
    painted(shader, material.userData['look'] as Paint | undefined);
  };
  material.customProgramCacheKey = () => `${key}|living`;
  return part;
}

const made = new WeakMap<BufferGeometry, MeshPart>();
/** Of a figure from its file, once: with a phone, alive. */
export function alive(part: MeshPart, look: Paint): MeshPart {
  if (!part.geometry.hasAttribute(PARTS)) return part;
  const before = made.get(part.geometry);
  if (before) return before;
  part.material.userData['look'] = look;
  const one = living({ geometry: withPhone(atRest(part)), material: part.material, matrix: new Matrix4() });
  made.set(part.geometry, one);
  return one;
}

/** Where the head of the one in a wheelchair is: from the middle of the chair, in metres. */
const SEATED_HEAD = [-0.004, 1.18, -0.258] as const;
const SEATED: Paint = { sleeve: 9, eyes: [0.036, 1.185], faceless: true };
/**
 * Who sits in a wheelchair has no parts in the file, and there a bald orange head without a face: here it turns, and gets skin, a face and short hair. Once for each file.
 * `vRest` counts from the middle of the head, as on those who stand.
 */
export function seated(part: MeshPart): MeshPart {
  const before = made.get(part.geometry);
  if (before) return before;
  const { material } = part;
  const [x, y, z] = SEATED_HEAD;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { skyTime: skyUniforms.skyTime, phones: { value: 0 } });
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\n${LIVING}
        const vec3 HEAD = vec3(${x}, 0.0, ${z});
        vec3 seated(vec3 v, float high, float who, float point) {
          float turn = drift(skyTime * 0.62 + who * 61.0);
          v -= HEAD * point;
          v.xz = bow(v.xz, 0.6 * sign(turn) * smoothstep(0.08, 0.4, abs(turn)) * smoothstep(1.04, 1.1, high));
          return v + HEAD * point;
        }`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `float who = habit(instanceMatrix[3].xz);
        vPhone = 0.0;
        vArm = 0.0;
        vBare = 1.0;
        vRest = position - HEAD;
        vec3 objectNormal = seated(normal, position.y, who, 0.0);`,
      )
      .replace('#include <begin_vertex>', 'vec3 transformed = seated(position, position.y, who, 1.0);');
    painted(shader, SEATED);
    // From the forehead over the ears to the neck.
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.022, 0.018, 0.015), step(${y - 0.09}, vRest.y) * smoothstep(-0.006, 0.006, vRest.y - ${y} - 0.62 * vRest.z));\n#include <roughnessmap_fragment>`,
    );
  };
  material.customProgramCacheKey = () => 'seated';
  const one = { geometry: atRest(part), material, matrix: new Matrix4() };
  made.set(part.geometry, one);
  return one;
}
