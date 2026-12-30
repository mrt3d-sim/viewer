import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, DataUtils, DoubleSide, Euler, Float16BufferAttribute, Float32BufferAttribute, MathUtils, Matrix4, MeshLambertMaterial, Quaternion, Vector3, type ColorRepresentation, type IUniform } from 'three';
import { grainMap, SLABS } from '../scene/grain';
import { MIRRORED, SKY, withSky } from '../scene/skyLook';

export type P3 = readonly [number, number, number];

/**
 * What makes a face shine: nothing, the night, or a signal that is out or on. Kept in the alpha of its colour.
 * `metal` is punched metal: its colour holds a place on the wall instead, in diamonds along and up, and how light the wall is there.
 * `pane` and `gloss` are the windows and the paint of a vehicle, which mirror the sky.
 * `leaf` is the dark inside of a clipped plant, whose leaves lie on it (`foliage.ts`).
 * `stone` is stone and concrete, painted or not: its edges are chipped, its paint peels, and tyres have left their marks.
 * `steel` rusts under its screws; that of what stands for a real building is left as `no`.
 * `litter` lies about, each piece `put` in its place: so small that far off it shrinks to nothing before it would flicker.
 * From `gloss` on, and `no`, they take the tint of their instance.
 */
export const SHINE = { no: 0, night: 1, out: 2, on: 3, metal: 4, pane: 5, gloss: 6, leaf: 7, stone: 8, steel: 9, litter: 10 } as const;
export type Shine = (typeof SHINE)[keyof typeof SHINE];

const UP = new Vector3(0, 1, 0);

/** −0.5 … 0.5, always the same one for the n-th thing of a row: nothing in a street stands quite straight, and no two are alike. `of`: another one for each of its measures. */
export function uneven(n: number, of = 0): number {
  const s = Math.sin(n * 12.9898 + of * 78.233) * 43758.5453;
  return s - Math.floor(s) - 0.5;
}

/** The n-th of its kind is up to 6 % lighter or darker. */
export const tone = (n: number): number => 1 + 0.12 * uneven(n, 9);

/** Coloured parts that end as one mesh, so as one draw. */
export class Solid {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly color: number[] = [];
  /** How wide and how high the flat side of a corner is, in metres, below 0 where the corner lies at the beginning; 0: that way it has no edges. The shader makes them round. Of litter: x and z from its middle. */
  private readonly side: number[] = [];
  private readonly index: number[] = [];
  /** The first corner and the first index of each part. */
  private readonly starts: [corner: number, index: number][] = [];

  /** `color`: one for the whole part, or three numbers for each of its corners. `sides`: width and height of each four corners that are a flat side. */
  add(part: BufferGeometry, color: string | readonly number[], shine: Shine = SHINE.no, sides?: readonly (readonly [number, number])[]): this {
    const own = typeof color === 'string' ? new Color(color).toArray() : color;
    const { position, normal, uv } = part.attributes;
    const first = this.begin();
    for (let i = 0; i < position!.count; i++) {
      this.position.push(position!.getX(i), position!.getY(i), position!.getZ(i));
      this.normal.push(normal!.getX(i), normal!.getY(i), normal!.getZ(i));
      for (let k = 0; k < 3; k++) this.color.push(own[(3 * i + k) % own.length]!);
      this.color.push(1 + shine);
      const [wide, high] = sides?.[Math.floor(i / 4)] ?? [0, 0];
      this.side.push(uv && uv.getX(i) > 0.5 ? wide : -wide, uv && uv.getY(i) > 0.5 ? high : -high);
    }
    for (let i = 0; i < part.index!.count; i++) this.index.push(first + part.index!.getX(i));
    return this;
  }

  box([x0, y0, z0]: P3, [x1, y1, z1]: P3, color: string, shine?: Shine): this {
    const [x, y, z] = [x1 - x0, y1 - y0, z1 - z0];
    const sides = [[z, y], [x, z], [x, y]] as const;
    return this.add(new BoxGeometry(x, y, z).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), color, shine, sides.flatMap((side) => [side, side]));
  }

  /** Round, from one point to another. */
  tube(from: P3, to: P3, r0: number, r1: number, sides: number, color: string, shine?: Shine): this {
    const axis = new Vector3(...to).sub(new Vector3(...from));
    const length = axis.length();
    const part = new CylinderGeometry(r1, r0, length, sides).translate(0, length / 2, 0);
    part.applyQuaternion(new Quaternion().setFromUnitVectors(UP, axis.divideScalar(length))).translate(...from);
    return this.add(part, color, shine);
  }

  /** A flat face; its corners go round against the clock, seen from the side that shows. `normal`: lit as if it lay that way, so it is a piece of something round and has no edges. */
  quad(a: P3, b: P3, c: P3, d: P3, color: ColorRepresentation, normal?: P3, shine: Shine = SHINE.no): this {
    const at = [a, b, c, d].map((p) => new Vector3(...p));
    // Of the two diagonals: two corners may be the same point, and a face without a normal is black on some GPUs.
    const n = normal ?? at[2]!.clone().sub(at[0]!).cross(at[3]!.clone().sub(at[1]!)).normalize().toArray();
    const { r, g, b: blue } = new Color(color);
    const first = this.begin();
    const [wide, high] = normal ? [0, 0] : [at[1]!.distanceTo(at[0]!), at[3]!.distanceTo(at[0]!)];
    at.forEach((p, i) => {
      this.position.push(p.x, p.y, p.z);
      this.normal.push(...n);
      this.color.push(r, g, blue, 1 + shine);
      this.side.push(i === 1 || i === 2 ? wide : -wide, i > 1 ? high : -high);
    });
    this.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
    return this;
  }

  /** One piece of a curve, which goes on before `a` and behind `b`: it has edges only on its long sides. */
  piece(a: P3, b: P3, c: P3, d: P3, color: ColorRepresentation): this {
    this.quad(a, b, c, d, color);
    for (let i = this.side.length - 8; i < this.side.length; i += 2) this.side[i] = 0;
    return this;
  }

  /** A top with four corners, against the clock from above, and its walls down to `low`. */
  block(top: readonly [P3, P3, P3, P3], low: number, color: string, shine?: Shine): this {
    this.quad(...top, color, undefined, shine);
    top.forEach((from, i) => {
      const to = top[(i + 1) % 4]!;
      // From its lower edge on, so that the second measure of its side is its height.
      this.quad([from[0], low, from[2]], [to[0], low, to[2]], to, from, color, undefined, shine);
    });
    // Its five faces are one part.
    this.starts.length -= 4;
    return this;
  }

  /** The parts of another one, turned and moved; its front, +x, comes to look `degrees` from +x towards +z. `n` as in `askew` and `tone`. */
  put(other: Solid, [x, y, z]: P3, degrees = 0, n?: number): this {
    const first = this.position.length / 3;
    const place = placing(x, y, z, degrees);
    if (n !== undefined) askew(place, n);
    const light = n === undefined ? 1 : tone(n);
    const p = new Vector3();
    for (let i = 0; i < other.position.length; i += 3) {
      p.fromArray(other.position, i).applyMatrix4(place).toArray(this.position, this.position.length);
      if (other.color[(i / 3) * 4 + 3] === 1 + SHINE.litter) this.side.push(p.x - x, p.z - z);
      else this.side.push(other.side[(i / 3) * 2]!, other.side[(i / 3) * 2 + 1]!);
      p.fromArray(other.normal, i).transformDirection(place).toArray(this.normal, this.normal.length);
    }
    other.color.forEach((c, i) => this.color.push(i % 4 === 3 ? c : c * light));
    for (const [corner, index] of other.starts) this.starts.push([first + corner, this.index.length + index]);
    for (const i of other.index) this.index.push(first + i);
    return this;
  }

  /** A part begins here; the number of its first corner. */
  private begin(): number {
    const first = this.position.length / 3;
    this.starts.push([first, this.index.length]);
    return first;
  }

  /** Each part on its own, for what one cannot walk through (`src/obstacles`): its corners, and its triangles by their numbers. */
  *parts(): Generator<{ corners: P3[]; triangles: number[] }> {
    for (const [i, [corner, index]] of this.starts.entries()) {
      const [end, last] = this.starts[i + 1] ?? [this.position.length / 3, this.index.length];
      const corners = Array.from({ length: end - corner }, (_, k) => this.position.slice(3 * (corner + k), 3 * (corner + k) + 3) as unknown as P3);
      yield { corners, triangles: this.index.slice(index, last).map((k) => k - corner) };
    }
  }

  geometry(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('normal', new Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute('color', new Float32BufferAttribute(this.color, 4));
    geometry.setAttribute('side', new Float16BufferAttribute(this.side.map(DataUtils.toHalfFloat), 2));
    geometry.setIndex(this.index);
    return geometry;
  }
}

/** Where a thing stands and how far it is turned from +x (north) towards +z (east). */
export function placing(x: number, y: number, z: number, degrees = 0, scale = 1): Matrix4 {
  return new Matrix4().makeRotationY((-degrees * Math.PI) / 180).scale(new Vector3(scale, scale, scale)).setPosition(x, y, z);
}

/** The n-th of its kind stands a little askew: it leans and is turned by up to 0.7 degrees in all, and is up to 1.5 cm out of its place and in the ground. */
export function askew(place: Matrix4, n: number): Matrix4 {
  const turn = (of: number): number => MathUtils.degToRad((2 * 0.7) / Math.sqrt(3)) * uneven(n, of);
  const [x, y, z] = [12, 13, 14].map((i) => place.elements[i]!) as [number, number, number];
  return place
    .multiply(new Matrix4().makeRotationFromEuler(new Euler(turn(6), turn(7), turn(8))))
    .setPosition(x + 0.021 * uneven(n, 1), y + 0.015 * (uneven(n, 3) - 0.5), z + 0.021 * uneven(n, 2));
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
 * What years in the street leave on a thing: its dust up to the knee, on what lies flat too, and dark runs where the rain comes down; steel rusts under a screw, stone is chipped at its edges, its paint
 * peels and tyres rub along it. Strengths by eye (`assumption`). `much`: less for the paint of a car, which is washed. `kind`: its `SHINE`. `level`: 1 on a face that looks up, 0 on a wall, -1 under a roof.
 * `px`: metres in a pixel; what is finer fades.
 */
const WORN = /* glsl */ `
  uniform sampler2D grain;
  varying vec3 vPlace;
  varying vec4 vSide;
  varying float vTwist;
  /** How far the next edge of this side is, in metres. */
  float toEdge() {
    vec2 off = min(vSide.xy, vSide.zw - vSide.xy) + 1.0 - step(1e-4, vSide.zw);
    return min(off.x, off.y);
  }

  vec3 worn(vec3 color, int kind, float level, float px) {
    float much = kind == ${SHINE.gloss} ? 0.4 : 1.0;
    float flat_ = smoothstep(0.7, 0.95, level);
    // On a roof larger and turned, or one sees from above how the noise comes round again.
    vec2 at = abs(level) > 0.7 ? mat2(0.29, 0.11, -0.11, 0.29) * vPlace.xz : vec2(vPlace.x + vPlace.z, vPlace.y);
    // Slanted, for tops and sides alike. The other way round where vTwist says so, as on a side that looks between +x and -z: there both ways over it would go along one line of the noise, and a post looked like a twisted cable.
    vec2 over = vPlace.xz + vPlace.y * vec2(0.7, vTwist < -0.05 ? -0.7 : 0.7);
    float spots = texture2D(grain, at / 3.7).g - 0.5;
    float fine = texture2D(grain, over / 1.9).r - 0.5;
    // Straight down on a flat side that leans, too: along it goes whichever way it does not face.
    vec3 faces = abs(cross(dFdx(vPlace), dFdy(vPlace)));
    float along = vSide.z == 0.0 ? vPlace.x + vPlace.z : faces.x > faces.z ? vPlace.z : vPlace.x;
    float runs = 3.0 * (textureLod(grain, vec2(along * 0.13, vPlace.y * 0.014), 1.5).r - 0.5) * (1.0 - smoothstep(0.7, 0.95, abs(level)));
    if (kind == ${SHINE.no}) {
      // What has no finish of its own is kept clean, the real buildings first of all: on a high wall short, faint runs under its upper edge, on what hangs over nothing, on a roof only even dust.
      runs *= 0.6 * smoothstep(0.4, 1.9, vSide.w) * (1.0 - smoothstep(0.0, 0.9, vSide.w - vSide.y + 1.2 * spots)) * smoothstep(-0.3, 0.0, level);
      spots *= 0.5 * smoothstep(-0.9, 0.0, level) * (1.0 - flat_);
      // A high roof is made of sheets 1.2 m wide, with seams.
      float sheet = vPlace.x / 1.2;
      color *= mix(1.0, laid(vec2(sheet, 0.5), vec2(fwidth(sheet), 0.01), vec2(0.012, 0.0), 0.09, 0.5), flat_ * step(2.5, vPlace.y));
    }
    float foot = max(1.0 - smoothstep(0.02, 0.6, vPlace.y - 0.25 + 0.8 * spots), 0.45 * flat_ * smoothstep(-0.25, 0.25, spots));
    float near = clamp(1.4 - px / 0.02, 0.0, 1.0);
    float off = toEdge();
    if (kind == ${SHINE.stone} && near > 0.0) {
      float bits = texture2D(grain, over / 1.3).g - 0.5;
      // Its paint has gone where it was thin; under it, and where a corner broke off, is the grey of the stone.
      vec3 bare = vec3(0.29, 0.28, 0.26) * (1.0 + 0.5 * fine);
      float gone = smoothstep(0.17, 0.2, bits + 0.45 * spots + 0.12 * fine);
      float chip = 1.0 - smoothstep(-0.004, 0.004, off - 0.09 * max(0.0, bits + 0.1 * fine - 0.12));
      // Long thin scratches, broken up: short dark spots would look like the shadow of something.
      float rubber = smoothstep(0.6, 0.66, texture2D(grain, vec2(at.x / 13.0, at.y / 0.17)).g) * smoothstep(-0.25, 0.25, texture2D(grain, vec2(at.x / 0.9, at.y / 0.3)).r - 0.5) * (1.0 - flat_) * (1.0 - smoothstep(0.5, 0.75, vPlace.y));
      color = mix(color, bare, near * max(0.75 * gone, 0.85 * chip)) * (1.0 - 0.4 * near * rubber);
    }
    color *= 1.0 + much * (0.14 * fine - 0.2 * smoothstep(0.02, 0.4, runs) - 0.3 * max(0.0, spots));
    if (kind == ${SHINE.steel} && near > 0.0 && flat_ < 0.5) {
      vec2 cell = at / vec2(0.83, 1.07);
      float which = anyOf(floor(cell));
      if (which > 0.4) {
        vec2 from = (fract(cell) - vec2(0.2 + 6.0 * (which - 0.4), 0.75)) * vec2(0.83, 1.07);
        float width = 0.006 + 0.02 * min(1.0, -from.y / 0.3);
        float rust = max(step(length(from), 0.009), (1.0 - smoothstep(0.3 * width, width + px, abs(from.x + 0.03 * fine * from.y))) * (1.0 - smoothstep(-0.01, 0.012, from.y)) * smoothstep(-0.55, -0.02, from.y));
        color = mix(color, vec3(0.19, 0.075, 0.025), 0.55 * near * rust);
      }
    }
    // Hands, shoes and brooms rub the edges bright.
    color *= 1.0 + 0.26 * near * much * (1.0 - smoothstep(0.002, 0.014, off)) * (0.7 + fine);
    return mix(color, color * 0.55 + vec3(0.035, 0.029, 0.021), 0.6 * much * foot);
  }

  /** Every edge is round over one centimetre, so that a thin line of light runs along it. Seen from more than about ten metres it is finer than a pixel. at: from here to the camera. */
  vec3 rounded(vec3 normal, vec3 at, float px) {
    float r = max(0.01, 0.8 * px);
    float fades = clamp(2.0 - px / 0.008, 0.0, 1.0);
    if (vSide.z + vSide.w == 0.0 || fades == 0.0) return normal;
    vec2 before = vec2(1.0) - clamp(vSide.xy / r, 0.0, 1.0);
    vec2 behind = vec2(1.0) - clamp((vSide.zw - vSide.xy) / r, 0.0, 1.0);
    vec2 lean = behind - before;
    if (lean == vec2(0.0)) return normal;
    // The ways on this side along which its two measures grow.
    vec3 right = -dFdx(at), up = -dFdy(at);
    vec3 a = cross(up, normal), b = cross(normal, right);
    vec2 dx = dFdx(vSide.xy), dy = dFdy(vSide.xy);
    vec3 out_ = lean.x * (a * dx.x + b * dy.x) + lean.y * (a * dx.y + b * dy.y);
    return normalize(normal + 0.9 * fades * out_ / max(dot(right, a), 1e-9));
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
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', 'attribute vec2 side;\nvarying vec3 vPlace;\nvarying vec4 vSide;\nvarying float vTwist;\n#include <common>')
      .replace('#include <color_vertex>', `#include <color_vertex>\n#ifdef USE_INSTANCING_COLOR\nif (color.a > 1.5 && color.a < ${SHINE.gloss}.5) vColor = color;\n#endif`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vPlace = position;
        // Over 0 where the slant to +x and +z goes across more of the noise, below 0 where the one to -z does.
        vTwist = normal.z * (normal.x - normal.y / 0.7);
        vSide = vec4(step(0.0, side) * side, abs(side));
        if (color.a > ${SHINE.litter}.5) {
          vSide = vec4(0.0);
          vec4 lies = vec4(position, 1.0);
          #ifdef USE_INSTANCING
            lies = instanceMatrix * lies;
          #endif
          transformed.xz -= side * smoothstep(30.0, 60.0, distance((modelMatrix * lies).xyz, cameraPosition));
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `uniform float night;\n#include <common>${PUNCHED}${SLABS}${WORN}${LEAFY}${vehicle ? SKY + MIRRORED : ''}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        int lamp = int(vColor.a + 0.5) - 1;
        float px = max(length(dFdx(vViewPosition)), length(dFdy(vViewPosition)));
        float lit = lamp == ${SHINE.night} ? night : lamp == ${SHINE.on} ? 1.8 : 0.0;
        if (lamp == ${SHINE.metal}) diffuseColor.rgb = punched(vColor.rgb);
        else if (lamp == ${SHINE.leaf}) diffuseColor.rgb *= leafy();
        else if (lamp == ${SHINE.out} || lamp == ${SHINE.on}) diffuseColor.rgb *= 0.12;
        else if (lamp == ${SHINE.no} || lamp == ${SHINE.gloss} || lamp == ${SHINE.stone} || lamp == ${SHINE.steel}) diffuseColor.rgb = worn(diffuseColor.rgb, lamp, dot(normalize(vNormal), (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), px);
        ${vehicle ? VEHICLE : ''}
        diffuseColor.a = opacity;
        ${SHEEN}`,
      )
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\nif (lamp != ${SHINE.leaf}) normal = rounded(normal, vViewPosition, px);`)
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
