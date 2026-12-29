import { Color, Float32BufferAttribute, Mesh, MeshStandardMaterial, ShapeUtils, type BufferGeometry, type Texture, type Vector2 } from 'three';
import { endInSky, MIRRORED } from '../scene/skyLook';
import data from './landmarks.json';
import { Builder, corners } from './worldGeometry';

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
  /** The ground floor, when it is not just darker: shop windows between columns of this colour. */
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

/** A part: its foot and its top in metres over the ground of the streets, and its outline against the clock from above, as x and −z. */
export interface Part {
  id: LandmarkId;
  from: number;
  top: number;
  outline: Vector2[];
  look: Look;
}

export const LANDMARK_PARTS: readonly Part[] = (Object.entries(data) as [LandmarkId, number[][]][]).flatMap(([id, parts]) =>
  parts.map(([from, top, ...ring], i) => {
    const outline = corners(ring);
    if (ShapeUtils.isClockWise(outline)) outline.reverse();
    const { looks } = LANDMARKS[id];
    return { id, from: from!, top: top!, outline, look: looks[i] ?? looks[looks.length - 1]! };
  }),
);

const FOOT_M = 5;
const FOOT_SHADE = 0.62;
const SHOP = { glass: '#6B7A80', open: [0.86, 0.8] } as const;
const ROOF = '#8B8A85';
const BLANK = [0, 0] as const;

/** `clear`: how much of a building at a place is to be seen, 0 … 1: towards the edge they turn into the sky. */
export function landmarkGeometry(clear: (x: number, z: number) => number, parts = LANDMARK_PARTS): BufferGeometry {
  const b = new Builder();
  const pane: number[] = [];
  const open: number[] = [];
  for (const { from: foot, top, outline, look } of parts) {
    const alpha = clear(outline[0]!.x, -outline[0]!.y);
    const paint = (color: string, k: number): number[] => [...new Color(color).multiplyScalar(k).toArray(), alpha];
    const glass = [...new Color(look.glass).toArray(), look.dull ? 0 : 1];
    const shop = [...new Color(SHOP.glass).toArray(), 1];
    const share = (opening: readonly [number, number], count: number): void => {
      for (let i = 0; i < count; i++) {
        pane.push(...(opening === SHOP.open ? shop : glass));
        open.push(...opening);
      }
    };
    const street = foot === 0 ? Math.min(FOOT_M, top) : foot;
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
          [foot, street, paint(look.foot ?? wall, look.foot ? 1 : FOOT_SHADE), paint(look.foot ?? wall, look.foot ? 1 : FOOT_SHADE), look.foot && opening !== BLANK ? SHOP.open : opening],
          [street, top, paint(wall, 0.84), paint(wall, 1), opening],
        ] as const;
        for (const [low, high, dark, light, glazed] of bands) {
          if (high === low) continue;
          const v = b.vertex(p, low, out, dark, 0, low / look.storey);
          b.vertex(q, low, out, dark, u, low / look.storey);
          b.vertex(q, high, out, light, u, high / look.storey);
          b.vertex(p, high, out, light, 0, high / look.storey);
          b.index.push(v, v + 1, v + 2, v, v + 2, v + 3);
          share(glazed, 4);
        }
      }
    });
    const first = b.position.length / 3;
    for (const p of outline) b.vertex(p, top, [0, 1, 0], paint(ROOF, 1), 0, 0.5);
    share(BLANK, outline.length);
    for (const [i, j, k] of ShapeUtils.triangulateShape(outline, []) as [number, number, number][]) b.index.push(first + i, first + j, first + k);
  }
  const geometry = b.build(4);
  geometry.setAttribute('glass', new Float32BufferAttribute(pane, 4));
  geometry.setAttribute('open', new Float32BufferAttribute(open, 2));
  return geometry;
}

/** The named buildings, in one draw. The shader draws their windows: sharp from near by, one even tone from afar. `lit`: which are lit at night. */
export function landmarks(lit: Texture, clear: (x: number, z: number) => number): Mesh<BufferGeometry, MeshStandardMaterial> {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9, emissive: '#FFFFFF', emissiveMap: lit, emissiveIntensity: 0, transparent: true });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', 'attribute vec4 glass;\nattribute vec2 open;\nvarying vec4 vGlass;\nvarying vec2 vOpen;\nvarying vec2 vBay;\n#include <common>')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlass = glass;\nvOpen = open;\nvBay = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `varying vec4 vGlass;
        varying vec2 vOpen;
        varying vec2 vBay;
        // How much glass lies between 0 and x, when the middle of each unit is open.
        vec2 glassTo(vec2 x) { return floor(x) * vOpen + clamp(fract(x) - 0.5 + 0.5 * vOpen, vec2(0.0), vOpen); }
        #include <common>`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec2 wide = max(fwidth(vBay), vec2(1e-4));
        vec2 shares = (glassTo(vBay + 0.5 * wide) - glassTo(vBay - 0.5 * wide)) / wide;
        float pane = shares.x * shares.y;
        // No two windows the same, as long as one can be told from the next.
        float blind = fract(sin(dot(floor(vBay), vec2(12.99, 78.23))) * 43758.5) - 0.5;
        float close = 1.0 - min(1.0, max(wide.x, wide.y));
        diffuseColor.rgb = mix(diffuseColor.rgb, vGlass.rgb * (1.0 + (0.08 + 0.42 * vGlass.a) * blind * close), pane);
        // No pane hangs quite like the next one.
        vec4 inGlass = pane * vGlass.a * mirrored(normalize(vViewPosition), normalize(normalize(vNormal) + 0.035 * close * vec3(blind, fract(blind * 57.3) - 0.5, 0.0)), 0.24);
        diffuseColor.rgb *= 1.0 - inGlass.a;`,
      )
      .replace('#include <normal_pars_fragment>', `#include <normal_pars_fragment>\n${MIRRORED}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.35, pane * vGlass.a);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = totalEmissiveRadiance * pane * vGlass.a + inGlass.rgb;');
  };
  endInSky(material);
  const mesh = new Mesh(landmarkGeometry(clear), material);
  mesh.name = 'landmarks';
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.renderOrder = -0.5;
  mesh.raycast = () => {};
  return mesh;
}
