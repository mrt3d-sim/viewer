import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, Matrix4, MeshLambertMaterial, Quaternion, Vector3, type ColorRepresentation, type IUniform } from 'three';
import { grainMap } from '../scene/grain';
import { MIRRORED, SKY, withSky } from '../scene/skyLook';

export type P3 = readonly [number, number, number];

/**
 * What makes a face shine: nothing, the night, or a signal that is out or on. Kept in the alpha of its colour.
 * `metal` is punched metal: its colour holds a place on the wall instead, in diamonds along and up, and how light the wall is there.
 * `pane` and `gloss` are the windows and the paint of a vehicle, which mirror the sky.
 * `leaf` is a clipped hedge, whose flat sides show leaves; those of a `tree` have faces of their own and get only a little of it.
 * From `gloss` on, and `no`, they take the tint of their instance.
 */
export const SHINE = { no: 0, night: 1, out: 2, on: 3, metal: 4, pane: 5, gloss: 6, leaf: 7, tree: 8 } as const;
export type Shine = (typeof SHINE)[keyof typeof SHINE];

const UP = new Vector3(0, 1, 0);

/** Coloured parts that end as one mesh, so as one draw. */
export class Solid {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly color: number[] = [];
  private readonly index: number[] = [];

  /** `color`: one for the whole part, or three numbers for each of its corners. */
  add(part: BufferGeometry, color: string | readonly number[], shine: Shine = SHINE.no): this {
    const own = typeof color === 'string' ? new Color(color).toArray() : color;
    const { position, normal } = part.attributes;
    const first = this.position.length / 3;
    for (let i = 0; i < position!.count; i++) {
      this.position.push(position!.getX(i), position!.getY(i), position!.getZ(i));
      this.normal.push(normal!.getX(i), normal!.getY(i), normal!.getZ(i));
      for (let k = 0; k < 3; k++) this.color.push(own[(3 * i + k) % own.length]!);
      this.color.push(1 + shine);
    }
    for (let i = 0; i < part.index!.count; i++) this.index.push(first + part.index!.getX(i));
    return this;
  }

  box([x0, y0, z0]: P3, [x1, y1, z1]: P3, color: string, shine?: Shine): this {
    return this.add(new BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), color, shine);
  }

  /** Round, from one point to another. */
  tube(from: P3, to: P3, r0: number, r1: number, sides: number, color: string, shine?: Shine): this {
    const axis = new Vector3(...to).sub(new Vector3(...from));
    const length = axis.length();
    const part = new CylinderGeometry(r1, r0, length, sides).translate(0, length / 2, 0);
    part.applyQuaternion(new Quaternion().setFromUnitVectors(UP, axis.divideScalar(length))).translate(...from);
    return this.add(part, color, shine);
  }

  /** A flat face; its corners go round against the clock, seen from the side that shows. `normal`: lit as if it lay that way. */
  quad(a: P3, b: P3, c: P3, d: P3, color: ColorRepresentation, normal?: P3, shine: Shine = SHINE.no): this {
    const at = [a, b, c, d].map((p) => new Vector3(...p));
    // Of the two diagonals: two corners may be the same point, and a face without a normal is black on some GPUs.
    const n = normal ?? at[2]!.clone().sub(at[0]!).cross(at[3]!.clone().sub(at[1]!)).normalize().toArray();
    const { r, g, b: blue } = new Color(color);
    const first = this.position.length / 3;
    for (const p of at) {
      this.position.push(p.x, p.y, p.z);
      this.normal.push(...n);
      this.color.push(r, g, blue, 1 + shine);
    }
    this.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
    return this;
  }

  /** A top with four corners, against the clock from above, and its walls down to `low`. */
  block(top: readonly [P3, P3, P3, P3], low: number, color: string, shine?: Shine): this {
    this.quad(...top, color, undefined, shine);
    top.forEach((from, i) => {
      const to = top[(i + 1) % 4]!;
      this.quad(from, [from[0], low, from[2]], [to[0], low, to[2]], to, color, undefined, shine);
    });
    return this;
  }

  /** The parts of another one, turned and moved; its front, +x, comes to look `degrees` from +x towards +z. */
  put(other: Solid, [x, y, z]: P3, degrees = 0): this {
    const first = this.position.length / 3;
    const place = placing(x, y, z, degrees);
    const p = new Vector3();
    for (let i = 0; i < other.position.length; i += 3) {
      p.fromArray(other.position, i).applyMatrix4(place).toArray(this.position, this.position.length);
      p.fromArray(other.normal, i).transformDirection(place).toArray(this.normal, this.normal.length);
    }
    for (const c of other.color) this.color.push(c);
    for (const i of other.index) this.index.push(first + i);
    return this;
  }

  geometry(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('normal', new Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute('color', new Float32BufferAttribute(this.color, 4));
    geometry.setIndex(this.index);
    return geometry;
  }
}

/** Where a thing stands and how far it is turned from +x (north) towards +z (east). */
export function placing(x: number, y: number, z: number, degrees = 0, scale = 1): Matrix4 {
  return new Matrix4().makeRotationY((-degrees * Math.PI) / 180).scale(new Vector3(scale, scale, scale)).setPosition(x, y, z);
}

/** Diamonds with dark joints: in each a lighter frame round its punched middle, in some of them bright. From afar, where they would flicker, one grey. */
const PUNCHED = /* glsl */ `
  vec3 punched(vec3 at) {
    vec2 cell = vec2(at.x + at.y, at.x - at.y);
    vec2 off = abs(fract(cell) - 0.5);
    vec2 size = fwidth(cell);
    float away = max(off.x, off.y);
    float soft = max(size.x, size.y);
    float bright = step(0.62, fract(sin(dot(floor(cell), vec2(12.9898, 78.233))) * 43758.5453));
    float frame = smoothstep(0.2 - soft, 0.2 + soft, away);
    float joint = smoothstep(0.46 - soft, 0.46 + soft, away);
    float shade = mix(0.72, 1.08 + bright * 0.4, frame) * (1.0 - 0.6 * joint);
    return vec3(0.212, 0.224, 0.232) * mix(shade, 0.95, clamp(soft * 2.4 - 0.25, 0.0, 1.0)) * at.z;
  }`;

/** Leaves, light and dark, in larger clumps. One slanted way to lay the noise on serves the top and all sides. */
const LEAFY = /* glsl */ `
  float leafy() {
    vec2 at = vec2(vPlace.x + 0.71 * vPlace.z, vPlace.y + 0.71 * vPlace.z);
    float leaf = texture2D(grain, at / 2.3).b - 0.5;
    float clump = texture2D(grain, at / 11.0).g - 0.5;
    return 1.0 + 1.25 * leaf + 1.3 * clump;
  }`;

/**
 * What the street leaves on a thing that stands there: its dust up to the knee, on what lies flat too, and dark runs where the rain comes down. Strengths by eye (`assumption`).
 * `much`: 1 for stone and steel, less for paint that is washed. `level`: 1 on a face that looks up, 0 on a wall, -1 under a roof.
 */
const WORN = /* glsl */ `
  uniform sampler2D grain;
  varying vec3 vPlace;
  vec3 worn(vec3 color, float much, float level) {
    float flat_ = smoothstep(0.7, 0.95, level);
    // On a roof larger and turned, or one sees from above how the noise comes round again.
    vec2 at = abs(level) > 0.7 ? mat2(0.29, 0.11, -0.11, 0.29) * vPlace.xz : vec2(vPlace.x + vPlace.z, vPlace.y);
    float spots = texture2D(grain, at / 3.7).g - 0.5;
    float fine = texture2D(grain, vec2(vPlace.x + 0.7 * vPlace.y, vPlace.z + 0.7 * vPlace.y) / 1.9).r - 0.5;
    float runs = 3.0 * (textureLod(grain, vec2(at.x * 0.13, at.y * 0.014), 1.5).r - 0.5) * (1.0 - smoothstep(0.7, 0.95, abs(level)));
    float foot = max(1.0 - smoothstep(0.02, 0.6, vPlace.y - 0.25 + 0.8 * spots), 0.45 * flat_ * smoothstep(-0.25, 0.25, spots));
    color *= 1.0 + much * (0.14 * fine - 0.2 * smoothstep(0.02, 0.4, runs) - 0.3 * max(0.0, spots));
    return mix(color, color * 0.55 + vec3(0.035, 0.029, 0.021), 0.6 * much * foot);
  }`;

/**
 * The matt materials of the street mirror nothing: the light panels, with all that a standard material works out for them, took 2 to 3 ms of a frame (M1, resolution 2).
 * On things this rough they gave a pale sheen, stronger the flatter one looks along them: this much of the light, in white. The strengths are read off pictures from before
 * (`assumption`): the road, near and far, is within 5 of 255 of what it was.
 */
export const SHEEN = 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), 0.013 + 0.058 * pow3(1.0 - abs(dot(normalize(vViewPosition), normalize(vNormal)))));';

const VEHICLE = /* glsl */ `
        vec4 skyIn = vec4(0.0);
        if (lamp == ${SHINE.pane} || lamp == ${SHINE.gloss}) skyIn = mirrored(normalize(vViewPosition), normalize(vNormal), lamp == ${SHINE.pane} ? 0.13 : 0.045);
        diffuseColor.rgb *= 1.0 - skyIn.a;`;

/** For everything made of `Solid`. `night`: how bright the faces are that shine at night. `vehicle`: with paint and windows that mirror the sky, which all others need no program for. */
export function solidMaterial(night: IUniform<number>, vehicle = false): MeshLambertMaterial {
  // Shadows from both sides, as the street model throws them: another kind would need programs of its own, in the first frame.
  const material = new MeshLambertMaterial({ vertexColors: true, transparent: true, shadowSide: DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms['night'] = night;
    shader.uniforms['grain'] = { value: grainMap() };
    if (vehicle) withSky(shader.uniforms);
    // The tint of a car is that of its paint: its lamps stay as bright as they are. A plant has it on its leaves.
    shader.vertexShader = shader.vertexShader.replace('#include <common>', 'varying vec3 vPlace;\n#include <common>').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlace = position;').replace('#include <color_vertex>', `#include <color_vertex>\n#ifdef USE_INSTANCING_COLOR\nif (color.a > 1.5 && color.a < ${SHINE.gloss}.5) vColor = color;\n#endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `uniform float night;\n#include <common>${PUNCHED}${WORN}${LEAFY}${vehicle ? SKY + MIRRORED : ''}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        int lamp = int(vColor.a + 0.5) - 1;
        float lit = lamp == ${SHINE.night} ? night : lamp == ${SHINE.on} ? 1.8 : 0.0;
        if (lamp == ${SHINE.metal}) diffuseColor.rgb = punched(vColor.rgb);
        else if (lamp >= ${SHINE.leaf}) diffuseColor.rgb *= mix(1.0, leafy(), lamp == ${SHINE.leaf} ? 1.0 : 0.35);
        else if (lamp == ${SHINE.out} || lamp == ${SHINE.on}) diffuseColor.rgb *= 0.12;
        else if (lamp == ${SHINE.no} || lamp == ${SHINE.gloss}) diffuseColor.rgb = worn(diffuseColor.rgb, lamp == ${SHINE.no} ? 1.0 : 0.4, dot(normalize(vNormal), (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
        ${vehicle ? VEHICLE : ''}
        diffuseColor.a = opacity;
        ${SHEEN}`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `totalEmissiveRadiance += vColor.rgb * lit${vehicle ? ' + skyIn.rgb' : ''};
        // Lamps under the deck light the foot of the walls.
        if (lamp == ${SHINE.metal}) totalEmissiveRadiance += diffuseColor.rgb * night * 0.12 * smoothstep(0.65, 1.0, vColor.b);`,
      );
  };
  material.customProgramCacheKey = () => `solid ${vehicle}`;
  return material;
}
