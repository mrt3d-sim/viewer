import { CircleGeometry, Color, InstancedBufferAttribute, InstancedBufferGeometry, Float32BufferAttribute, MathUtils, Mesh, MeshStandardMaterial, ShaderMaterial, Vector2, type IUniform } from 'three';
import { mulberry32 } from '../crowd/mulberry32';
import { SKY, WIND, withSky } from '../scene/skyLook';
import { kerb, KERB_M, PALE, STONE } from './furniture';
import { hazeUniforms } from './haze';
import { Solid, type P3 } from './solid';
import { SURFACE } from './surfaces';
import type { Flat } from './thamrin';
import { GUST } from './wind';

/** The round pond of the map: middle and radius. */
export const POND = { x: -390.5, z: 3, r: 39.7 } as const;
/** The traffic island round it: a circle that covers the corners of the inner edge of the road. */
export const ISLAND = { x: -388.7, z: -0.4, r: 52.4 } as const;
/** The flower beds of the map, from … to, in degrees from +x towards +z. There they lie 47 … 50 m from the middle; our road is wider, so here nearer to the water. */
const BEDS = [[-40.3, -18.3], [17.4, 40.3], [140.1, 163.3], [193.4, 220.4]] as const;
const BED = { from: 43.4, to: 46.4, y: 0.62 } as const;
/** In patches along a bed. */
const FLOWERS = ['#A83A62', '#4E6B32', '#C27A2A', '#4E6B32', '#B0402F', '#C9A544', '#4E6B32'] as const;

/** Of the paving and of its kerb: what lies flat is painted later, so a paving that lies lower would show through the stones. */
export const ISLAND_Y = 0.3;
const WATER_Y = 0.42;
const RIM_Y = 0.66;
/** The plain column in the middle of the pond: its top over the ground, and its radius at the foot and at the top (`assumption`). */
export const COLUMN = { top: 24, r: 1.25, tip: 1.05 } as const;

const on = (centre: { x: number; z: number }, r: number, degrees: number, y: number): P3 => {
  const a = (degrees * Math.PI) / 180;
  return [centre.x + Math.cos(a) * r, y, centre.z + Math.sin(a) * r];
};

/** A ring or a part of one: its top, and its walls down to `low`. */
function ring(s: Solid, centre: { x: number; z: number }, r0: number, r1: number, low: number, high: number, steps: number, color: string, from = 0, to = 360): void {
  for (let i = 0; i < steps; i++) {
    const [a, b] = [from + ((to - from) * i) / steps, from + ((to - from) * (i + 1)) / steps];
    s.piece(on(centre, r1, b, high), on(centre, r1, a, high), on(centre, r0, a, high), on(centre, r0, b, high), color);
    s.piece(on(centre, r1, b, low), on(centre, r1, a, low), on(centre, r1, a, high), on(centre, r1, b, high), STONE);
    if (r0 > 0) s.piece(on(centre, r0, a, low), on(centre, r0, b, low), on(centre, r0, b, high), on(centre, r0, a, high), STONE);
  }
  if (to - from < 360) {
    s.quad(on(centre, r0, from, low), on(centre, r0, from, high), on(centre, r1, from, high), on(centre, r1, from, low), STONE);
    s.quad(on(centre, r1, to, low), on(centre, r1, to, high), on(centre, r0, to, high), on(centre, r0, to, low), STONE);
  }
}

/** As x and −z, like the shapes of the ground. */
export const circle = (centre: { x: number; z: number }, r: number): Vector2[] =>
  Array.from({ length: 96 }, (_, i) => {
    const [x, , z] = on(centre, r, -i * 3.75, 0);
    return new Vector2(x, -z);
  });

/** A bed with its frame, as `ring` lays it. */
const bedOutline = ([from, to]: readonly [number, number]): Vector2[] => {
  const side = (r: number): Vector2[] => Array.from({ length: 11 }, (_, i) => on(POND, r, MathUtils.lerp(from - 0.3, to + 0.3, i / 10), 0)).map(([x, , z]) => new Vector2(x, -z));
  return [...side(BED.from - 0.25), ...side(BED.to + 0.25).reverse()];
};

/** The paving of the island, from the rim of the basin to the kerb, round the beds, and in it two bands of paler stone round the water. */
export const islandFlats = (): Flat[] =>
  (
    [
      ['#85827A', circle(ISLAND, ISLAND.r - KERB_M), POND.r + 1, BEDS.map(bedOutline)],
      ['#9E9B91', circle(POND, POND.r + 2.6), POND.r + 1, []],
      ['#9E9B91', circle(POND, POND.r + 7.7), POND.r + 7.2, []],
    ] as const
  ).map(([color, outline, inner, holes]) => ({ color, surface: SURFACE.slabs, rings: [outline, circle(POND, inner), ...holes], y: () => ISLAND_Y }));

/** The kerb of the island, the basin and the flower beds. In the middle a plain round column that copies nothing: the monument there is a work of art (decision 603). `light` as in `thamrinSolids`. */
export function island(s: Solid, light = false): void {
  const edge = circle(ISLAND, ISLAND.r).map((p): [number, number] => [p.x, -p.y]);
  kerb(s, edge, 0, () => ISLAND_Y, { piece: light ? 3 : 1 });
  ring(s, POND, POND.r - 0.1, POND.r + 1, 0, RIM_Y, 96, PALE);
  for (const [from, to] of BEDS) {
    ring(s, POND, BED.from - 0.25, BED.to + 0.25, 0, BED.y, 10, PALE, from - 0.3, to + 0.3);
    ring(s, POND, BED.from, BED.to, 0, BED.y + 0.02, 10, '#4A4234', from, to);
  }
  ring(s, POND, 0, 4.6, 0, WATER_Y + 0.4, 40, PALE);
  ring(s, POND, 0, 2.9, 0, WATER_Y + 0.8, 40, '#BDBBB3');
  s.tube([POND.x, WATER_Y + 0.8, POND.z], [POND.x, COLUMN.top, POND.z], COLUMN.r, COLUMN.tip, 20, PALE);
}

/** The flowers in the beds: where each bush stands, and its colour. */
export function flowers(): { at: P3; color: string }[] {
  return BEDS.flatMap(([from, to], bed) =>
    [0, 1, 2].flatMap((row) => {
      const r = BED.from + 0.5 + row;
      const n = Math.floor((((to - from) * Math.PI) / 180) * r);
      return Array.from({ length: n }, (_, i) => ({ at: on(POND, r, from + ((to - from) * (i + 0.5)) / n, BED.y), color: FLOWERS[Math.floor(i / 2.6 + row * 0.5 + bed * 2) % FLOWERS.length]! }));
    }),
  );
}

export interface Water {
  mesh: Mesh<CircleGeometry, MeshStandardMaterial>;
  jets: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  time: IUniform<number>;
  /** How bright the falling water is. */
  light: IUniform<Color>;
}

/** Of each jet: where it stands round the middle, how far out it begins and comes down, how high it goes. */
function jetList(light: boolean): number[][] {
  const some = (n: number): number => (light ? Math.round(n / 2) : n);
  const round = (n: number, r0: number, r1: number, h: number, w: number): number[][] => Array.from({ length: n }, (_, i) => [(i / n) * Math.PI * 2, r0, r1, h, w]);
  return [...round(some(56), 37, 34.4, 1.7, 0.8), ...round(some(40), 27, 14, 6.2, 1), ...round(some(16), 2.2, 7.4, 5, 1), ...round(9, 1.9, 4.8, 8.6, 1.1), ...round(5, 1.6, 3.1, 11, 1.2)];
}

const STEPS = 12;
/** So far a gust takes the end of a jet along, for each metre that it goes up (`assumption`). */
const LEANS = 0.09;

/** The surface with its small waves, and the jets: one draw each. `light`: fewer jets, for a phone. */
export function water(light: boolean): Water {
  const time = { value: 0 };
  const material = new MeshStandardMaterial({ color: '#356670', roughness: 0.28, transparent: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms['time'] = time;
    withSky(shader.uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', 'varying vec2 vAt;\n#include <common>').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `uniform float time;\nvarying vec2 vAt;\n${SKY}\n#include <common>`)
      .replace(
        '#include <color_fragment>',
        `float r = length(vAt);
        float ripple = sin(r * 5.0 - time * 5.0 + sin(atan(vAt.y, vAt.x) * 20.0) * 1.5);
        float foam = exp(-abs(r - 14.0) * 0.8) + 0.6 * exp(-abs(r - 34.4) * 1.4) + 0.45 * exp(-max(r - 7.0, 0.0) * 0.7);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.72, 0.84, 0.88), clamp(foam, 0.0, 1.0) * (0.5 + 0.2 * ripple));`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `// Bent a little, or the waves would draw a net.
        vec2 bent = vAt + 1.9 * vec2(sin(vAt.y * 0.31 + time * 0.3), sin(vAt.x * 0.27 - time * 0.25));
        vec2 slope = vec2(0.8, 0.6) * cos(dot(bent, vec2(0.8, 0.6)) * 2.1 + time * 1.7);
        slope += vec2(-0.5, 0.87) * cos(dot(bent, vec2(-0.5, 0.87)) * 3.3 + time * 2.3);
        slope += vec2(0.97, -0.26) * cos(dot(bent, vec2(0.97, -0.26)) * 1.3 + time * 1.1);
        normal = normalize(normal + (viewMatrix * vec4(slope.x, 0.0, slope.y, 0.0)).xyz * 0.035);`,
      )
      .replace(
        '#include <lights_fragment_maps>',
        `#include <lights_fragment_maps>
        // In place of the lamps in the room that the steel in the station mirrors.
        radiance = skyLook(transformDirectionByInverseViewMatrix(reflect(-geometryViewDir, normal), viewMatrix));`,
      );
  };
  const surface = new CircleGeometry(POND.r, 64).rotateX(-Math.PI / 2);
  const mesh = new Mesh(surface, material);
  mesh.position.set(POND.x, WATER_Y, POND.z);

  const jets = jetList(light);
  const ribbon = new InstancedBufferGeometry();
  const strip = Array.from({ length: STEPS + 1 }, (_, i) => [-1, i / STEPS, 0, 1, i / STEPS, 0]).flat();
  ribbon.setAttribute('position', new Float32BufferAttribute(strip, 3));
  ribbon.setIndex(Array.from({ length: STEPS }, (_, i) => [0, 1, 3, 0, 3, 2].map((k) => i * 2 + k)).flat());
  ribbon.setAttribute('jet', new InstancedBufferAttribute(Float32Array.from(jets.flatMap((j) => j.slice(0, 4))), 4));
  const rand = mulberry32(5);
  ribbon.setAttribute('kind', new InstancedBufferAttribute(Float32Array.from(jets.flatMap((j) => [j[4]!, rand()])), 2));
  ribbon.instanceCount = jets.length;
  const colour = { value: new Color(1, 1, 1) };
  const spray = new ShaderMaterial({
    uniforms: { ...hazeUniforms(), time, light: colour, opacity: { value: 0 } },
    fog: true,
    transparent: true,
    depthWrite: false,
    side: 2,
    vertexShader: /* glsl */ `
      attribute vec4 jet;
      attribute vec2 kind;
      uniform float time;
      varying vec3 vAt;
      #include <fog_pars_vertex>
      ${GUST}
      float blows;
      vec3 path(float s) {
        float r = mix(jet.y, jet.z, s);
        vec2 taken = vec2(${WIND.x.toFixed(2)}, ${WIND.y.toFixed(2)}) * ${LEANS.toFixed(2)} * jet.w * blows * s * s;
        return vec3(cos(jet.x) * r + taken.x, jet.w * 4.0 * s * (1.0 - s), sin(jet.x) * r + taken.y);
      }
      void main() {
        blows = 0.15 + gustAt(modelMatrix[3].xz + vec2(cos(jet.x), sin(jet.x)) * jet.y, time);
        float s = position.y;
        vec4 p = modelViewMatrix * vec4(path(s), 1.0);
        vec4 q = modelViewMatrix * vec4(path(s + 0.03), 1.0);
        vec2 along = normalize(q.xy - p.xy + vec2(1e-5, 0.0));
        p.xy += vec2(-along.y, along.x) * position.x * kind.x * mix(0.07, 0.42, s);
        gl_Position = projectionMatrix * p;
        vFogDepth = -p.z;
        vAt = vec3(position.x, s, kind.y);
      }`,
    fragmentShader: /* glsl */ `
      uniform float time;
      uniform float opacity;
      uniform vec3 light;
      varying vec3 vAt;
      #include <fog_pars_fragment>
      void main() {
        float edge = 1.0 - vAt.x * vAt.x;
        float drops = 0.7 + 0.3 * sin(vAt.y * 42.0 - time * 13.0 + vAt.z * 6.3 + vAt.x * 3.0) * sin(vAt.y * 19.0 - time * 9.0 + vAt.z * 17.0);
        gl_FragColor = vec4(light, opacity * edge * drops * mix(0.85, 0.22, vAt.y));
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const falling = new Mesh(ribbon, spray);
  falling.position.set(POND.x, WATER_Y, POND.z);
  falling.frustumCulled = false;
  return { mesh, jets: falling, time, light: colour };
}
