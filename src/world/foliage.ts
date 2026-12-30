import { BufferGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, MathUtils, MeshLambertMaterial, Quaternion, ShaderChunk, Vector3, type IUniform } from 'three';
import { mulberry32 } from '../crowd/mulberry32';
import { grainMap } from '../scene/grain';
import { WIND } from '../scene/skyLook';
import { LEAF_PARTS, leafMap, type LeafPart } from './leafMap';
import type { P3 } from './solid';
import { GUST, GUSTS_S } from './wind';

const UP = new Vector3(0, 1, 0);
const FORWARD = new Vector3(0, 0, 1);
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const CORNERS = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]] as const;

/**
 * Cards with leaves cut out of them, and wood, as one geometry. `loose`: how much a corner flutters: up to 0.01 is wood, which has no leaves cut out, and below 0 a leaf keeps its colour, whatever that of the
 * whole plant is.
 */
class Plant {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly color: number[] = [];
  private readonly uv: number[] = [];
  private readonly loose: number[] = [];
  private readonly bark: number[] = [];
  private readonly index: number[] = [];

  /** `loose`: 0 for the bark of a tree, `RINGED` for that of a palm. */
  wood(from: P3, to: P3, r0: number, r1: number, sides: number, color: string, loose = 0): this {
    const axis = new Vector3(...to).sub(new Vector3(...from));
    const length = axis.length();
    // It begins a little inside the piece before it: where two pieces of a bent trunk only met, one saw through between them.
    const part = new CylinderGeometry(r1, r0, length + 0.02, sides, 1, true).translate(0, length / 2 - 0.01, 0).applyQuaternion(new Quaternion().setFromUnitVectors(UP, axis.divideScalar(length))).translate(...from);
    const first = this.position.length / 3;
    const tone = new Color(color);
    const { position, normal, uv } = part.attributes;
    for (let i = 0; i < position!.count; i++) {
      this.corner(new Vector3().fromBufferAttribute(position!, i), new Vector3().fromBufferAttribute(normal!, i), tone, ...LEAF_PARTS.tree.map((at) => at + 0.25) as [number, number], loose, [uv!.getX(i), from[1] + uv!.getY(i) * length]);
    }
    for (let i = 0; i < part.index!.count; i++) this.index.push(first + part.index!.getX(i));
    return this;
  }

  /** `at`: the corners of a card, with their places on its part of the picture; `lit`: the way it faces the light, which is that of the plant there and not its own. */
  card(part: LeafPart, at: readonly Vector3[], uv: readonly (readonly [number, number])[], lit: Vector3, color: Color, loose: number): this {
    const first = this.position.length / 3;
    const [u, v] = LEAF_PARTS[part];
    at.forEach((p, i) => this.corner(p, lit, color, u + uv[i]![0] / 2, v + uv[i]![1] / 2, loose));
    this.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
    return this;
  }

  /** A square card round a place, `size` metres wide, that looks to `way`, turned anyhow. */
  spray(part: LeafPart, at: Vector3, way: Vector3, spin: number, size: number, lit: Vector3, color: Color, loose: number): this {
    const turn = new Quaternion().setFromUnitVectors(FORWARD, way).multiply(new Quaternion().setFromAxisAngle(FORWARD, spin));
    return this.card(part, CORNERS.map(([a, b]) => new Vector3(a * size, b * size, 0).applyQuaternion(turn).add(at)), CORNERS.map(([a, b]) => [a + 0.5, b + 0.5] as const), lit, color, loose);
  }

  /** `bark`: on wood, turns round it and metres up. */
  private corner(p: Vector3, n: Vector3, { r, g, b }: Color, u: number, v: number, loose: number, bark: readonly [number, number] = [0, 0]): void {
    this.position.push(p.x, p.y, p.z);
    this.normal.push(n.x, n.y, n.z);
    this.color.push(r, g, b);
    this.uv.push(u, v);
    this.loose.push(loose);
    this.bark.push(...bark);
  }

  geometry(): BufferGeometry {
    const geometry = new BufferGeometry();
    for (const [name, list, size] of [['position', this.position, 3], ['normal', this.normal, 3], ['color', this.color, 3], ['uv', this.uv, 2], ['loose', this.loose, 1], ['bark', this.bark, 2]] as const) geometry.setAttribute(name, new Float32BufferAttribute(list, size));
    return geometry.setIndex(this.index);
  }
}

/** The lumps that a crown is made of: middle, radius, and how flat. A round tree with a dense crown, and one that spreads its leaves in storeys: both are common along the streets of Jakarta. */
const CROWNS: readonly (readonly (readonly [at: P3, r: number, flat: number])[])[] = [
  [
    [[0, 5.5, 0], 1.85, 1],
    [[1.75, 4.95, 0.45], 1.45, 1],
    [[-1.55, 5.05, 0.9], 1.5, 1],
    [[-0.6, 4.75, -1.7], 1.45, 1],
    [[0.75, 6.65, -0.45], 1.4, 1],
    [[-0.9, 6.35, 0.5], 1.3, 1],
    [[0.9, 4.65, 1.75], 1.25, 1],
    [[1.15, 5.5, -1.5], 1.3, 1],
  ],
  [
    [[0.95, 3.7, 0.3], 1.55, 0.3],
    [[-1, 3.85, 0.75], 1.5, 0.3],
    [[-0.1, 3.75, -1.2], 1.5, 0.3],
    [[0.6, 4.95, -0.55], 1.45, 0.3],
    [[-0.65, 5.05, 0.35], 1.45, 0.3],
    [[0.2, 6.15, 0.25], 1.3, 0.32],
    [[-0.1, 7.15, -0.1], 0.85, 0.4],
  ],
];
/** How thick the trunk of a tree is at its foot, and that of a palm. */
const TRUNK = { tree: 0.25, palm: 0.18 } as const;
const BARK = '#5F564B';
/** Wood that is this `loose` has the rings of a palm. Leaves begin at `LEAF`. */
const [RINGED, LEAF] = [0.005, 0.01];
const DARK_LEAF = new Color('#1C2713');

/** A street tree, about 8 m high. `count`: how many sprays of leaves, `size` metres wide, so how heavy it is. */
export function leafyTree(kind: 0 | 1, count: number, size: number): BufferGeometry {
  const rand = mulberry32(7 + kind);
  const lumps = CROWNS[kind]!;
  const top = kind ? 6.9 : 3.5;
  const s = new Plant().wood([0, 0, 0], [0.01, 0.45, 0.01], TRUNK.tree, 0.17, 8, BARK).wood([0.01, 0.45, 0.01], [0.05, top, 0.05], 0.17, kind ? 0.05 : 0.12, 8, BARK);
  for (const [[x, y, z]] of kind ? lumps : lumps.slice(1, 6)) s.wood([0.04, kind ? y - 0.35 : 2.5 + rand() * 0.8, 0.04], [x * 0.75, y - (kind ? 0.05 : 0.3), z * 0.75], kind ? 0.05 : 0.085, 0.03, 5, BARK);
  const area = lumps.reduce((sum, [, r]) => sum + r * r, 0);
  const middle = new Vector3(0, kind ? 5 : 5.2, 0);
  const green = new Color(kind ? '#536B35' : '#4A5F33');
  for (const [at, r, flat] of lumps) {
    const lump = new Vector3(...at);
    // Behind the outer leaves it is dark, not sky.
    for (let i = 0; i < 3; i++) {
      const way = flat < 1 ? UP.clone().setX(0.5 * (rand() - 0.5)).setZ(0.5 * (rand() - 0.5)) : [UP, FORWARD, new Vector3(1, 0, 0)][i]!.clone().add(new Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5));
      s.spray('tree', lump, way.normalize(), rand() * 6.28, r * 1.55, UP, DARK_LEAF, 0.3);
    }
    const n = Math.round((count * r * r) / area);
    for (let i = 0; i < n; i++) {
      const y = 1 - (2 * (i + 0.5)) / n;
      const out = new Vector3(Math.cos(i * GOLDEN) * Math.sqrt(1 - y * y), y, Math.sin(i * GOLDEN) * Math.sqrt(1 - y * y));
      const p = out.clone().multiplyScalar(r * (0.5 + 0.5 * Math.sqrt(rand())));
      p.y *= flat;
      p.add(lump);
      const face = out.clone().multiplyScalar(flat < 1 ? 0.2 : 0.55).add(new Vector3(rand() - 0.5, flat < 1 ? 1.1 : rand() - 0.2, rand() - 0.5).multiplyScalar(1.7)).normalize();
      // Lit as a round thing: outwards from its lump, and from the whole crown.
      const lit = out.clone().add(p.clone().sub(middle).normalize()).normalize();
      // Darker below and inside, where less of the sky is seen.
      const open = MathUtils.clamp(kind ? 0.5 + 0.35 * out.y + 0.12 * (Math.hypot(p.x, p.z) - 1) : 0.42 + 0.2 * (p.y - 4.4) + 0.16 * (p.distanceTo(middle) - 1.2), 0, 1);
      const color = green.clone().multiplyScalar(0.42 + 0.72 * open + (rand() - 0.5) * 0.16);
      color.r *= 0.92 + rand() * 0.3;
      s.spray('tree', p, face, rand() * 6.28, size * (0.8 + rand() * 0.45), lit, color, 0.6 + rand() * 0.4);
    }
  }
  return s.geometry();
}

/** What is solid of each kind of tree, and of a palm last: how thick its trunk is, and round its crown the radius and the heights from … to. The outermost leaves give way. */
export const PLANT_FORMS: readonly { trunk: number; crown: readonly [r: number, low: number, high: number] }[] = [
  ...CROWNS.map((lumps) => ({
    trunk: TRUNK.tree,
    crown: [0.85 * Math.max(...lumps.map(([[x, , z], r]) => Math.hypot(x, z) + r)), Math.min(...lumps.map(([[, y], r, flat]) => y - r * flat)), Math.max(...lumps.map(([[, y], r, flat]) => y + r * flat))] as const,
  })),
  { trunk: TRUNK.palm, crown: [2.2, 6.4, 9.2] },
];

/** A palm, about 9 m high, with two rows of leaflets on each frond. */
export function palm(): BufferGeometry {
  const s = new Plant();
  const bend = (y: number): P3 => [0.0072 * y * y, y, 0];
  for (let i = 0; i < 4; i++) s.wood(bend(i * 1.9), bend((i + 1) * 1.9), TRUNK.palm - i * 0.016, TRUNK.palm - (i + 1) * 0.016, 8, '#877B6D', RINGED);
  const [hx, hy] = bend(7.6);
  s.wood([hx, hy, 0], [hx + 0.02, hy + 0.7, 0], 0.1, 0.05, 6, '#6C7F45', RINGED);
  const rand = mulberry32(3);
  const top = new Vector3(hx, hy + 0.45, 0);
  const STEPS = 5;
  for (let n = 0; n < 17; n++) {
    const rise = 1.15 - (n / 17) * 1.55;
    const [long, sags] = [2.7 + rand() * 0.5, 0.62 + 0.12 * rand()];
    const along = new Vector3(Math.cos(n * GOLDEN), 0, Math.sin(n * GOLDEN));
    const side = new Vector3(-along.z, 0, along.x);
    const spine = (t: number): Vector3 => top.clone().addScaledVector(along, long * t * (1 - 0.12 * t)).add(new Vector3(0, long * (0.55 * rise * t - sags * t * t), 0));
    const tone = new Color('#5C7B3C').multiplyScalar(0.62 + 0.4 * Math.max(0, rise) + rand() * 0.12);
    for (let i = 0; i < STEPS; i++) {
      const [v0, v1] = [i / STEPS, (i + 1) / STEPS];
      const [p, q] = [spine(v0), spine(v1)];
      for (const e of [-1, 1]) {
        const hang = (at: Vector3, t: number): Vector3 => at.clone().addScaledVector(side, e * 0.62).setY(at.y - 0.2 - 0.22 * t);
        const lit = along.clone().addScaledVector(side, e).multiplyScalar(0.35).setY(0.85).normalize();
        s.card('palm', [p, q, hang(q, v1), hang(p, v0)], [[0.5, v0], [0.5, v1], [0.5 + e * 0.5, v1], [0.5 + e * 0.5, v0]], lit, tone, 0.5 + v0);
      }
    }
  }
  return s.geometry();
}

/**
 * Leaves that stand out from something clipped, so that nobody sees the block under them: from its top, its long sides and, with `ends`, from the short ones. It lies along x round 0, so long and with
 * that half width, its top at 0, and no leaf hangs lower than `high`. So many sprays, `size` metres wide.
 */
export function hedgeLeaves(long: number, high: number, half: number, [count, size]: readonly [count: number, size: number], ends = false): BufferGeometry {
  const rand = mulberry32(83);
  const s = new Plant();
  /** The middle of a spray lies no lower than this. */
  const low = Math.max(high / 3, high - 0.4 * size);
  /** Each side: from its middle along it, up it and out of it. */
  const sides = [
    ...[1, -1].map((e) => ({ at: [0, -low / 2, e * half], along: [long, 0, 0], up: [0, low, 0], out: [0, 0.25, e] })),
    { at: [0, 0, 0], along: [long, 0, 0], up: [0, 0, 2 * half], out: [0, 1, 0] },
    ...(ends ? [1, -1] : []).map((e) => ({ at: [(e * long) / 2, -low / 2, 0], along: [0, 0, 2 * half], up: [0, low, 0], out: [e, 0.25, 0] })),
  ].map(({ at, along, up, out }) => ({ at: new Vector3(...at), along: new Vector3(...along), up: new Vector3(...up), out: new Vector3(...out).normalize() }));
  /** What leaves have to cover of a side, down to its foot. */
  const face = ({ along, up, out }: (typeof sides)[number]): number => along.length() * (out.y > 0.9 ? up.length() : high);
  const area = sides.reduce((sum, side) => sum + face(side), 0);
  for (const side of sides) {
    const { at, along, up, out } = side;
    const n = Math.max(2, Math.round((count * face(side)) / area));
    for (let i = 0; i < n; i++) {
      // Evenly over the side: by chance alone some places would stay bare.
      const p = at.clone().addScaledVector(along, (i + 0.25 + 0.5 * rand()) / n - 0.5).addScaledVector(up, ((i * 0.618034 + 0.12 * rand()) % 1) - 0.5);
      const way = out.clone().add(new Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(0.9)).normalize();
      const color = new Color('#465A2E').multiplyScalar((1.07 + (0.45 * p.y) / high) * (0.85 + 0.35 * rand()));
      color.r *= 0.9 + 0.35 * rand();
      s.spray('hedge', p, way, rand() * 6.28, size * (0.8 + 0.4 * rand()), out, color, 0.35);
    }
  }
  return s.geometry();
}

/** A low bush, a metre wide: green leaves, and `blossoms` in the colour that each one that is planted gets; without them its leaves have it. */
export function bush(count: number, blossoms: boolean): BufferGeometry {
  const rand = mulberry32(13);
  const s = new Plant();
  const size = 0.42 * Math.sqrt(14 / count);
  for (let i = 0; i < count; i++) {
    const y = 1 - (i + 0.5) / count;
    const out = new Vector3(Math.cos(i * GOLDEN) * Math.sqrt(1 - y * y), y, Math.sin(i * GOLDEN) * Math.sqrt(1 - y * y));
    const way = out.clone().add(new Vector3(rand() - 0.5, rand() - 0.2, rand() - 0.5)).normalize();
    const flower = blossoms && i % 2 === 0;
    const color = blossoms && !flower ? new Color('#4B6331').multiplyScalar(0.7 + 0.4 * y) : new Color('#F2F2EA').multiplyScalar(0.62 + 0.3 * y + 0.14 * rand());
    s.spray(flower ? 'blossom' : 'hedge', out.clone().multiplyScalar(flower ? 0.5 : 0.42).setY(0.05 + 0.4 * y), way, rand() * 6.28, size * (0.85 + 0.4 * rand()), out, color, blossoms && !flower ? -0.35 : 0.35);
  }
  return s.geometry();
}

/** How far a crown goes with a gust at its top, metres; `loose` leaves flutter so far on their own. Waves come a whole number of times in `GUSTS_S`. */
const [SWAY_M, FLUTTER_M] = [0.42, 0.05];
const wave = (often: number): string => ((2 * Math.PI * often) / GUSTS_S).toFixed(6);

/** Of all plants made here. `wind`: seconds, which begin anew after `GUSTS_S`. */
export function foliageMaterial(wind: IUniform<number>): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ vertexColors: true, map: leafMap().texture, alphaTest: 0.5, alphaToCoverage: true, side: DoubleSide, forceSinglePass: true, transparent: true, shadowSide: DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { wind, grain: { value: grainMap() } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `attribute float loose;\nattribute vec2 bark;\nuniform float wind;\nvarying float vLoose;\nvarying vec2 vBark;\n${GUST}\n#include <common>`)
      .replace('#include <color_vertex>', '#include <color_vertex>\nif (loose < 0.0) vColor.rgb = color;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vLoose = abs(loose);
        vBark = bark;
        #ifdef USE_INSTANCING
          vec2 foot = instanceMatrix[3].xz;
          mat3 own = mat3(instanceMatrix);
        #else
          vec2 foot = vec2(0.0);
          mat3 own = mat3(1.0);
        #endif
        float gust = gustAt(foot, wind);
        // The trunk stands, the crown leans the more the higher it is, and swings back.
        float high = max(0.0, position.y - 1.5) / 7.0;
        float swings = 0.55 + 0.45 * sin(${wave(22)} * wind + 0.13 * foot.x + 0.21 * foot.y);
        vec3 push = vec3(${WIND.x.toFixed(2)}, 0.0, ${WIND.y.toFixed(2)}) * ${SWAY_M.toFixed(2)} * high * high * (0.12 + gust) * swings;
        float shiver = sin(${wave(98)} * wind + dot(position, vec3(2.1, 3.3, 1.7)) + foot.x) * ${FLUTTER_M.toFixed(2)} * vLoose * (0.25 + gust);
        push += vec3(shiver, 0.6 * shiver, -0.7 * shiver);
        transformed += transpose(own) * push / dot(own[1], own[1]);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `uniform sampler2D grain;
        varying float vLoose;
        varying vec2 vBark;
        /** Cracks lie where the noise is just one half. What is finer than a pixel counts as its mean: every smaller picture of the noise comes to one half, and from afar a whole trunk would be one crack. */
        float cracks(vec2 often, float aside, float wide, float mean) {
          vec2 at = vBark * often + aside;
          vec2 pixel = fwidth(at);
          return mix(1.0 - smoothstep(0.01, wide, abs(texture2D(grain, at).g - 0.5)), mean, smoothstep(0.04, 0.12, max(pixel.x, pixel.y)));
        }
        #include <common>`,
      )
      // The ramp of three.js begins where a pixel is half leaf, which would then cover nothing: every crown got thinner with the distance.
      .replace('#include <alphatest_fragment>', 'diffuseColor.a = clamp((diffuseColor.a - 0.5) / max(fwidth(diffuseColor.a), 0.0001) + 0.5, 0.0, 1.0);\nif (diffuseColor.a == 0.0) discard;')
      .replace(
        '#include <map_fragment>',
        `if (vLoose > ${LEAF}) {
          #include <map_fragment>
        } else {
          // Whole turns of the noise round the wood, or it would show a seam. Pale spots of lichen on all of it.
          bool ringed = vLoose > ${RINGED / 2};
          float spot = texture2D(grain, vBark * vec2(2.0, 0.7) + 0.37).g;
          float rough = texture2D(grain, vBark * vec2(4.0, 3.0)).r - 0.5;
          float dark;
          if (ringed) {
            // Where old fronds have been, a hand apart; between them fine fibres.
            float at = 8.0 * vBark.y + 0.7 * texture2D(grain, vBark * vec2(1.0, 0.2)).g;
            dark = 0.4 * smoothstep(0.36, 0.48, abs(fract(at) - 0.5)) * (1.0 - smoothstep(0.2, 0.6, fwidth(at)));
          } else {
            // Bark in long plates, with cracks between them, and finer ones on each.
            float wide = cracks(vec2(5.0, 0.8), 0.0, 0.07, 0.18);
            dark = 0.75 * wide + (1.0 - wide) * 0.5 * cracks(vec2(9.0, 2.1), 0.61, 0.06, 0.16);
          }
          diffuseColor.rgb *= (1.12 - dark) * (1.0 + 0.5 * rough) * (0.85 + 0.6 * smoothstep(0.55, 0.75, spot));
        }`,
      )
      // Lit as the crown lies there, not as each card does, and from behind some light comes through.
      .replace('#include <normal_fragment_begin>', `vec3 normal = normalize(normalize(vNormal) + (vLoose > ${LEAF} ? 0.3 : 0.0) * viewMatrix[1].xyz);\nvec3 nonPerturbedNormal = normal;`)
      .replace(
        '#include <lights_lambert_pars_fragment>',
        ShaderChunk.lights_lambert_pars_fragment.replace('vec3 irradiance = dotNL * directLight.color;', `vec3 irradiance = (dotNL + step(${LEAF}, vLoose) * 0.4 * saturate(-dot(geometryNormal, directLight.direction)) * vec3(0.95, 1.0, 0.4)) * directLight.color;`),
      );
  };
  return material;
}
