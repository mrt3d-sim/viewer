import { Color, Float32BufferAttribute, Mesh, MeshStandardMaterial, ShapeUtils, type BufferGeometry, type Texture, type Vector2 } from 'three';
import type { Obstacle, Spot } from '../obstacles/obstacles';
import { endInSky, MIRRORED } from '../scene/skyLook';
import data from './landmarks.json';
import { SHOP_WINDOW, shopUniforms } from './shopWindows';
import { Builder, corners, type Street } from './worldGeometry';

/** How the walls of a part look. The colours are by eye from public photos (`assumption`); no sign and no picture of a facade. */
interface Look {
  wall: string;
  glass: string;
  /** Metres from window to window and from storey to storey, and which share of that is glass. Across 1: bands round the building. */
  bay: number;
  storey: number;
  open: readonly [across: number, up: number];
  /** Metres without windows at both ends of a wall, up to which length of wall, and their colour when it is another one. */
  end?: readonly [metres: number, upTo?: number, wall?: string];
  /** The ground floor, when it is not just darker: tall panes (`shopWindows.ts`) between columns of this colour. */
  foot?: string;
  /** No glass: panels or open floors, dull by day and dark at night. */
  dull?: true;
}

interface Landmark {
  /** None where no source tells it. */
  name?: string;
  /** In English, when the building has a name of its own there. */
  en?: string;
  /** Its name shows from the start (decision 650); the others have a switch of their own. */
  known?: true;
  /** Of its parts in landmarks.json; the last one counts for the rest too. */
  looks: readonly [Look, ...Look[]];
}

export type LandmarkId = keyof typeof data;

const NET: Look = { wall: '#8E7F67', glass: '#A8977C', bay: 4, storey: 4.2, open: [0.97, 0.95], dull: true };
const BARE: Look = { wall: '#9C9385', glass: '#4A443C', bay: 7, storey: 4.2, open: [0.93, 0.62], dull: true };

/** Names as in OpenStreetMap, as plain text (decision 602). */
export const LANDMARKS: Record<LandmarkId, Landmark> = {
  'plaza-indonesia': {
    name: 'Plaza Indonesia',
    known: true,
    looks: [
      { wall: '#BFBCB4', glass: '#E2E0DA', bay: 7, storey: 5, open: [0.985, 0.975], foot: '#3D3E3F', dull: true },
      { wall: '#B79C7C', glass: '#6C7D84', bay: 3.3, storey: 5, open: [0.94, 0.74], end: [9], foot: '#57504A' },
    ],
  },
  'grand-hyatt': { name: 'Grand Hyatt Jakarta', known: true, looks: [{ wall: '#CFC6B4', glass: '#6F7378', bay: 3.2, storey: 3.7, open: [0.6, 0.5], end: [1.5] }] },
  'the-plaza': { name: 'The Plaza', looks: [{ wall: '#C9D2D8', glass: '#7F97AD', bay: 4.5, storey: 4.2, open: [0.91, 0.88] }] },
  keraton: { name: 'Keraton at The Plaza', looks: [{ wall: '#B9BEC2', glass: '#7D8389', bay: 2.6, storey: 4.7, open: [0.78, 0.94] }] },
  'wisma-nusantara': { name: 'Wisma Nusantara', known: true, looks: [{ wall: '#E3DFD5', glass: '#2C3440', bay: 3, storey: 3.9, open: [1, 0.46], end: [7.7, 30] }] },
  pullman: { name: 'Pullman Jakarta', known: true, looks: [{ wall: '#DDD9CC', glass: '#3A3F45', bay: 3.4, storey: 4, open: [0.52, 0.36], end: [2.5] }] },
  'plaza-bank-index': { name: 'Plaza Bank Index', known: true, looks: [{ wall: '#6E86A0', glass: '#2F4763', bay: 3, storey: 4.6, open: [0.965, 0.94] }] },
  // The map calls it Plasa Permata, which is the old name of Plaza Bank Index.
  'tower-east': { looks: [{ wall: '#E9E8E4', glass: '#5A6066', bay: 3, storey: 4.93, open: [1, 0.48] }] },
  pertamina: { name: 'Pertamina Training & Consulting', looks: [{ wall: '#E4E3DF', glass: '#1F4A7A', bay: 2.6, storey: 3.5, open: [0.94, 0.9], end: [5] }] },
  sinarmas: { name: 'Bank Sinarmas', looks: [{ wall: '#CFD4D8', glass: '#8FA6B8', bay: 3, storey: 2.1, open: [1, 0.46] }] },
  'sinarmas-land-plaza': { name: 'Sinarmas Land Plaza', looks: [{ wall: '#C4CACB', glass: '#8E9FA8', bay: 3, storey: 3.5, open: [0.84, 0.66] }] },
  'japanese-embassy': { name: 'Kedutaan Besar Jepang', en: 'Embassy of Japan', looks: [{ wall: '#A39A8E', glass: '#3B3835', bay: 9, storey: 3.5, open: [0.6, 0.42], end: [4] }] },
  'indonesia-1': { name: 'Indonesia-1', looks: [NET, BARE, NET, BARE] },
  kempinski: { name: 'Hotel Indonesia Kempinski', looks: [{ wall: '#DAD5C6', glass: '#565A54', bay: 4, storey: 3.5, open: [1, 0.55], end: [5, 200, '#A08B70'] }] },
  'kempinski-apartments': { name: 'Kempinski Private Apartment', looks: [{ wall: '#A9C0C2', glass: '#5E8A8F', bay: 3.6, storey: 3.8, open: [0.84, 0.66] }] },
  'grand-indonesia': { name: 'Grand Indonesia', looks: [{ wall: '#A79D8D', glass: '#5E8A8F', bay: 6, storey: 5, open: [0.84, 0.62], end: [2] }] },
  'menara-bca': { name: 'Menara BCA', looks: [{ wall: '#88A8AC', glass: '#5E8A8F', bay: 3, storey: 4.1, open: [0.92, 0.84] }] },
  mandarin: { name: 'Mandarin Oriental', looks: [{ wall: '#ECEBE6', glass: '#2B2F33', bay: 3.7, storey: 4.24, open: [0.7, 0.58], end: [2.5] }] },
  'deutsche-bank': { name: 'Deutsche Bank', looks: [{ wall: '#BFB9AC', glass: '#5B666D', bay: 3.4, storey: 4.2, open: [0.72, 0.55] }] },
};

/** The houses between them have no name and no likeness: five kinds in turn, each house a little lighter or darker than the next (`assumption`). */
const PLAIN: readonly Look[] = [
  { wall: '#9C9D9E', glass: '#4E5860', bay: 3.5, storey: 4, open: [0.62, 0.46] },
  { wall: '#A89E90', glass: '#565C5E', bay: 3.2, storey: 4, open: [0.5, 0.44], end: [1.5] },
  { wall: '#B3B0A8', glass: '#46525C', bay: 4, storey: 4, open: [1, 0.42], end: [2] },
  { wall: '#8F8A83', glass: '#4B5254', bay: 3, storey: 4, open: [0.46, 0.55] },
  { wall: '#A3A8AA', glass: '#5A6A75', bay: 3.6, storey: 4, open: [0.8, 0.56], end: [1] },
];

/** The walls of a house: their foot and their top in metres over the ground of the streets, and their outline against the clock from above, as x and −z. */
interface Walls {
  from: number;
  top: number;
  outline: Vector2[];
  look: Look;
}
export interface Part extends Walls {
  id: LandmarkId;
}

function outlineOf(ring: readonly number[]): Vector2[] {
  const outline = corners(ring);
  return ShapeUtils.isClockWise(outline) ? outline.reverse() : outline;
}

export const LANDMARK_PARTS: readonly Part[] = (Object.entries(data) as [LandmarkId, number[][]][]).flatMap(([id, parts]) =>
  parts.map(([from, top, ...ring], i) => {
    const { looks } = LANDMARKS[id];
    return { id, from: from!, top: top!, outline: outlineOf(ring), look: looks[i] ?? looks[looks.length - 1]! };
  }),
);

export const plainParts = ({ blocks }: Pick<Street, 'blocks'>): Walls[] =>
  blocks.map(([top, ...ring], n) => {
    const look = PLAIN[(n * 3) % PLAIN.length]!;
    return { from: 0, top: top!, outline: outlineOf(ring), look: { ...look, wall: `#${new Color(look.wall).multiplyScalar(0.92 + ((n * 0.618) % 1) * 0.16).getHexString()}` } };
  });

/** All of them as something solid, on ground at the height `y`. */
export const solidHouses = (street: Pick<Street, 'blocks'>, y = 0): Obstacle[] =>
  ([['building', LANDMARK_PARTS], ['house', plainParts(street)]] as const).flatMap(([name, parts]) => parts.map(({ from, top, outline }) => ({ name, at: outline.map(({ x, y: z }): Spot => [x, -z]), low: y + from, high: y + top })));

const FOOT_M = 5;
const FOOT_SHADE = 0.62;
const SHOP_OPEN = [0.86, 0.8] as const;
/** What stands for the glass of a tall pane, which has no colour of its own: black, and a sign for the shader. */
const SHOP_GLASS = [0, 0, 0, -1] as const;
const ROOF = '#8B8A85';
const BLANK = [0, 0] as const;

/** `clear`: how much of a building at a place is to be seen, 0 … 1: towards the edge they turn into the sky. `tall`: only the strips of wall with tall panes, or all but them. */
export function landmarkGeometry(clear: (x: number, z: number) => number, parts: readonly Walls[] = LANDMARK_PARTS, tall?: boolean): BufferGeometry {
  const b = new Builder();
  const pane: number[] = [];
  /** The share of each unit that is glass, and how many units a metre has, across and up. */
  const open: number[] = [];
  for (const { from: foot, top, outline, look } of parts) {
    const alpha = clear(outline[0]!.x, -outline[0]!.y);
    const paint = (color: string, k: number): number[] => [...new Color(color).multiplyScalar(k).toArray(), alpha];
    const glass = [...new Color(look.glass).toArray(), look.dull ? 0 : 1];
    const share = (opening: readonly [number, number], count: number, bays = 0): void => {
      for (let i = 0; i < count; i++) {
        pane.push(...(opening === SHOP_OPEN ? SHOP_GLASS : glass));
        open.push(...opening, bays, 1 / look.storey);
      }
    };
    // It ends with a floor.
    const street = foot === 0 ? Math.min(Math.max(1, Math.round(FOOT_M / look.storey)) * look.storey, top) : foot;
    outline.forEach((a, i) => {
      const c = outline[(i + 1) % outline.length]!;
      const length = a.distanceTo(c);
      const out = [(c.y - a.y) / length, 0, (c.x - a.x) / length] as const;
      const [blank, upTo = Infinity, endWall = look.wall] = look.end ?? [0];
      const end = length > blank * 2.5 && length <= upTo ? blank : 0;
      const stretches = [
        [0, end, endWall, BLANK],
        [end, length - end, look.wall, length < 2 ? BLANK : look.open],
        [length - end, length, endWall, BLANK],
      ] as const;
      for (const [s, e, wall, opening] of stretches) {
        if (e - s < 0.01) continue;
        const [p, q] = [a.clone().lerp(c, s / length), a.clone().lerp(c, e / length)];
        const u = Math.max(1, Math.round((e - s) / look.bay));
        const bands = [
          [foot, street, paint(look.foot ?? wall, look.foot ? 1 : FOOT_SHADE), paint(look.foot ?? wall, look.foot ? 1 : FOOT_SHADE), look.foot && opening !== BLANK ? SHOP_OPEN : opening],
          [street, top, paint(wall, 0.84), paint(wall, 1), opening],
        ] as const;
        for (const [low, high, dark, light, glazed] of bands) {
          if (high === low || (tall !== undefined && tall !== (glazed === SHOP_OPEN))) continue;
          const v = b.vertex(p, low, out, dark, 0, low / look.storey);
          b.vertex(q, low, out, dark, u, low / look.storey);
          b.vertex(q, high, out, light, u, high / look.storey);
          b.vertex(p, high, out, light, 0, high / look.storey);
          b.index.push(v, v + 1, v + 2, v, v + 2, v + 3);
          share(glazed, 4, u / (e - s));
        }
      }
    });
    if (tall) continue;
    const first = b.position.length / 3;
    for (const p of outline) b.vertex(p, top, [0, 1, 0], paint(ROOF, 1), 0, 0.5);
    share(BLANK, outline.length);
    for (const [i, j, k] of ShapeUtils.triangulateShape(outline, []) as [number, number, number][]) b.index.push(first + i, first + j, first + k);
  }
  const geometry = b.build(4);
  geometry.setAttribute('glass', new Float32BufferAttribute(pane, 4));
  geometry.setAttribute('open', new Float32BufferAttribute(open, 4));
  return geometry;
}

/** How far its glass lies behind a wall with small windows, in metres; the more of it is glass, the less (`assumption`). */
const DEPTH_M = 0.34;

/**
 * Walls with windows: `glassTo` says how much glass lies between 0 and x, when the middle of each unit is open. The glass lies behind the wall, so it moves against the edge of its window when one
 * walks by, and the edge throws its shadow on it. All of it from the place on the wall; no corner is made for it.
 */
const WINDOWS = /* glsl */ `
  varying vec4 vGlass;
  varying vec4 vOpen;
  varying vec2 vBay;
  varying vec2 vOnWall;
  vec2 glassTo(vec2 x) { return floor(x) * vOpen.xy + clamp(fract(x) - 0.5 + 0.5 * vOpen.xy, vec2(0.0), vOpen.xy); }
  float glassAt(vec2 at, vec2 wide) {
    vec2 shares = (glassTo(at + 0.5 * wide) - glassTo(at - 0.5 * wide)) / wide;
    return shares.x * shares.y;
  }
  /** What rain and dust have left on a wall: runs from the roof down, dirt at its foot. */
  float weathered() {
    float runs = 3.0 * (textureLod(skyNoise, vec2(vOnWall.x * 0.045, vOnWall.y * 0.0035), 2.0).r - 0.5);
    float spots = texture2D(skyNoise, vOnWall / 47.0).g - 0.5;
    return (1.0 - 0.17 * smoothstep(0.0, 0.5, runs) - 0.3 * max(0.0, spots)) * (0.8 + 0.2 * smoothstep(0.1, 2.6, vOnWall.y + 5.0 * spots));
  }`;

/**
 * All buildings. The shader draws their windows: sharp from near by, one even tone from afar. `lit`: which are lit at night. The strips of wall with tall panes are a draw of their own: with the
 * hall behind them in the same program every pixel of every house paid for it, 3 to 5 ms of a frame on the street (M1, resolution 2). That program is a long one, too: `panes` take the place of
 * `strips`, the same walls with dark glass and the program of the houses, once it is there.
 */
export function landmarks(lit: Texture, clear: (x: number, z: number) => number, street: Pick<Street, 'blocks'>): Record<'houses' | 'strips' | 'panes', Mesh<BufferGeometry, MeshStandardMaterial>> {
  const houses = drawn(landmarkGeometry(clear, [...LANDMARK_PARTS, ...plainParts(street)], false), wallMaterial(lit, false));
  const strips = drawn(landmarkGeometry(clear, LANDMARK_PARTS.filter(({ look }) => look.foot), true), houses.material);
  return { houses, strips, panes: drawn(strips.geometry, wallMaterial(lit, true)) };
}

function drawn(geometry: BufferGeometry, material: MeshStandardMaterial): Mesh<BufferGeometry, MeshStandardMaterial> {
  const mesh = new Mesh(geometry, material);
  mesh.name = 'landmarks';
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.renderOrder = -0.5;
  mesh.raycast = () => {};
  return mesh;
}

function wallMaterial(lit: Texture, tall: boolean): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9, emissive: '#FFFFFF', emissiveMap: lit, emissiveIntensity: 0, transparent: true });
  // By this three.js tells the two programs apart, too.
  if (tall) material.defines!['TALL_PANES'] = '';
  material.onBeforeCompile = (shader) => {
    if (tall) Object.assign(shader.uniforms, shopUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', 'attribute vec4 glass;\nattribute vec4 open;\nvarying vec4 vGlass;\nvarying vec4 vOpen;\nvarying vec2 vBay;\nvarying vec2 vOnWall;\n#include <common>')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlass = glass;\nvOpen = open;\nvBay = uv;\nvOnWall = vec2(position.x * normal.z - position.z * normal.x, position.y);');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec2 wide = max(fwidth(vBay), vec2(1e-4));
        float close = 1.0 - min(1.0, max(wide.x, wide.y));
        vec3 outwards = normalize(vNormal);
        vec3 toEye = normalize(vViewPosition);
        float hole = glassAt(vBay, wide);
        float pane = hole;
        float inSun = 1.0;
        vec2 at = vBay;
        // How much of it is glass with nothing to see behind it: a tall pane until the hall has come.
        #ifdef TALL_PANES
        float glazed = 1.0 - streetSeen;
        #else
        float glazed = abs(vGlass.a);
        #endif
        if (close > 0.0 && vOpen.z > 0.0) {
          vec3 upwards = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
          vec3 aside = cross(upwards, outwards);
          vec2 behind = ${DEPTH_M} * min(1.0, 2.4 * (1.0 - vOpen.y)) * vOpen.zw;
          vec2 most = 1.0 - vOpen.xy;
          at -= clamp(behind * vec2(dot(toEye, aside), dot(toEye, upwards)) / max(dot(toEye, outwards), 0.05), -most, most);
          pane = mix(hole, hole * glassAt(at, wide), close);
          vec3 toSun = (viewMatrix * vec4(skySun, 0.0)).xyz;
          inSun = mix(1.0, glassAt(at + clamp(behind * vec2(dot(toSun, aside), dot(toSun, upwards)) / max(dot(toSun, outwards), 0.05), -most, most), wide), close * hole * smoothstep(0.0, 0.1, dot(toSun, outwards)) * smoothstep(0.0, 0.1, skySun.y));
        }
        // No two windows the same, as long as one can be told from the next.
        float blind = fract(sin(dot(floor(vBay), vec2(12.99, 78.23))) * 43758.5) - 0.5;
        // A joint at each floor.
        float joint = (1.0 - smoothstep(0.0, wide.y, abs(fract(vBay.y + 0.5) - 0.5) - 0.012)) * close * step(0.001, vOpen.z);
        diffuseColor.rgb *= weathered() * (1.0 - 0.18 * joint);
        // Between the wall and the glass one sees the depth of the wall, which lies in its own shade.
        diffuseColor.rgb *= 1.0 - 0.42 * (hole - pane);
        diffuseColor.rgb = mix(diffuseColor.rgb, vGlass.rgb * (1.0 + (0.08 + 0.42 * glazed) * blind * close) * mix(0.55, 1.0, inSun), pane);
        // No pane hangs quite like the next one.
        vec4 inGlass = pane * glazed * mirrored(toEye, normalize(outwards + 0.035 * close * vec3(blind, fract(blind * 57.3) - 0.5, 0.0)), 0.24);
        diffuseColor.rgb *= 1.0 - inGlass.a;
        #ifdef TALL_PANES
        if (pane > 0.0) inGlass.rgb += pane * streetSeen * shopWindow(at, wide, outwards);
        #endif`,
      )
      .replace('#include <normal_pars_fragment>', `#include <normal_pars_fragment>\n${WINDOWS}\n${MIRRORED}\n#ifdef TALL_PANES\n${SHOP_WINDOW}\n#endif`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.35, pane * glazed);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n// The lamps of a room hang at its ceiling; the hall behind the tall panes has its own.\ntotalEmissiveRadiance = totalEmissiveRadiance * pane * max(vGlass.a, 0.0) * mix(1.0, 0.45 + 0.8 * fract(vBay.y), close) + inGlass.rgb;');
  };
  endInSky(material);
  return material;
}
