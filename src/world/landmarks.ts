import { Color, Float32BufferAttribute, Mesh, MeshStandardMaterial, ShapeUtils, type BufferGeometry, type Texture, type Vector2 } from 'three';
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
  /** Metres without windows at both ends of a wall, and their colour when it is another one. */
  end?: number;
  endWall?: string;
  /** Nobody works there: no window is lit at night. */
  empty?: true;
}

interface Landmark {
  name: string;
  /** In English, when the building has a name of its own there. */
  en?: string;
  /** Of its parts in landmarks.json; the last one counts for the rest too. */
  looks: readonly [Look, ...Look[]];
}

export type LandmarkId = keyof typeof data;

const TOWERS_OF_INDONESIA_1: Look = { wall: '#A29C92', glass: '#59666F', bay: 3.2, storey: 4.2, open: [0.8, 0.62] };
const BARE: Look = { wall: '#A09A8F', glass: '#3B3835', bay: 6.5, storey: 4.2, open: [0.88, 0.66], empty: true };

/** Names as in OpenStreetMap, as plain text (decision 602). */
export const LANDMARKS: Record<LandmarkId, Landmark> = {
  'plaza-indonesia': { name: 'Plaza Indonesia', looks: [{ wall: '#A58E72', glass: '#5B6B70', bay: 9, storey: 7.5, open: [0.42, 0.56], end: 3 }] },
  'grand-hyatt': { name: 'Grand Hyatt Jakarta', looks: [{ wall: '#D3CCBC', glass: '#525A5F', bay: 3.9, storey: 3.7, open: [0.56, 0.46], end: 1.5 }] },
  'the-plaza': {
    name: 'The Plaza',
    looks: [
      { wall: '#DEDEDA', glass: '#2F363B', bay: 9.5, storey: 7, open: [0, 0] },
      { wall: '#AEB8BE', glass: '#41525F', bay: 3, storey: 4.3, open: [0.86, 0.78] },
    ],
  },
  keraton: { name: 'Keraton at The Plaza', looks: [{ wall: '#8F9497', glass: '#3C4850', bay: 4, storey: 4.1, open: [0.7, 0.7] }] },
  'wisma-nusantara': { name: 'Wisma Nusantara', looks: [{ wall: '#E3E3DF', glass: '#3D464C', bay: 3, storey: 3.9, open: [1, 0.46], end: 4 }] },
  pullman: { name: 'Pullman Jakarta', looks: [{ wall: '#E4E4DF', glass: '#535C62', bay: 3.4, storey: 4, open: [0.52, 0.36], end: 1.5 }] },
  'plaza-bank-index': { name: 'Plaza Bank Index', looks: [{ wall: '#55616A', glass: '#26313A', bay: 2.4, storey: 4.9, open: [0.93, 0.72] }] },
  'plaza-permata': { name: 'Plaza Permata', looks: [{ wall: '#DFDED9', glass: '#4A5359', bay: 3, storey: 4.9, open: [1, 0.44] }] },
  pertamina: { name: 'Pertamina Training & Consulting', looks: [{ wall: '#D8DAD8', glass: '#2C5E8E', bay: 2.2, storey: 3.5, open: [0.93, 0.88], end: 4 }] },
  sinarmas: { name: 'Bank Sinarmas', looks: [{ wall: '#C2BCB0', glass: '#46525A', bay: 3, storey: 3.5, open: [1, 0.5] }] },
  'plaza-bii-2': { name: 'Plaza BII 2', looks: [{ wall: '#A7A091', glass: '#5F777B', bay: 2.8, storey: 3.5, open: [0.84, 0.66] }] },
  'japanese-embassy': { name: 'Kedutaan Besar Jepang', en: 'Embassy of Japan', looks: [{ wall: '#B9B2A4', glass: '#4B5459', bay: 3.6, storey: 3.5, open: [0.6, 0.5], end: 2 }] },
  'indonesia-1': { name: 'Indonesia-1', looks: [TOWERS_OF_INDONESIA_1, BARE, TOWERS_OF_INDONESIA_1, BARE] },
  kempinski: { name: 'Hotel Indonesia Kempinski', looks: [{ wall: '#DAD8CE', glass: '#454B49', bay: 4, storey: 3.5, open: [1, 0.55], end: 5, endWall: '#8E7660' }] },
  'kempinski-apartments': { name: 'Kempinski Private Apartment', looks: [{ wall: '#C3CBCE', glass: '#5C7B88', bay: 3.6, storey: 3.8, open: [0.82, 0.6] }] },
  'grand-indonesia': { name: 'Grand Indonesia', looks: [{ wall: '#9A9184', glass: '#4C8480', bay: 6, storey: 5, open: [0.84, 0.62], end: 2 }] },
  'menara-bca': { name: 'Menara BCA', looks: [{ wall: '#51687C', glass: '#2A445C', bay: 3, storey: 4.1, open: [0.92, 0.82] }] },
  mandarin: {
    name: 'Mandarin Oriental',
    looks: [
      { wall: '#D2D1CB', glass: '#4A5054', bay: 6, storey: 4, open: [0.7, 0.4] },
      { wall: '#E6E5E0', glass: '#43474B', bay: 3.7, storey: 4.24, open: [0.7, 0.58], end: 2.5 },
    ],
  },
  'deutsche-bank': {
    name: 'Deutsche Bank',
    looks: [
      { wall: '#BFB9AC', glass: '#50595E', bay: 4, storey: 3.9, open: [0.6, 0.5] },
      { wall: '#B4BABD', glass: '#4C6473', bay: 3, storey: 4.4, open: [0.8, 0.6] },
    ],
  },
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
const ROOF = '#8B8A85';
const BLANK = [0, 0] as const;

/** `clear`: how much of a building at a place is to be seen, 0 … 1 (haze). */
export function landmarkGeometry(clear: (x: number, z: number) => number, parts = LANDMARK_PARTS): BufferGeometry {
  const b = new Builder();
  const pane: number[] = [];
  const open: number[] = [];
  for (const { from: foot, top, outline, look } of parts) {
    const alpha = clear(outline[0]!.x, -outline[0]!.y);
    const paint = (color: string, k: number): number[] => [...new Color(color).multiplyScalar(k).toArray(), alpha];
    const glass = [...new Color(look.glass).toArray(), look.empty ? 0 : 1];
    const share = (opening: readonly [number, number], corners4: number): void => {
      for (let i = 0; i < corners4; i++) {
        pane.push(...glass);
        open.push(...opening);
      }
    };
    const street = foot === 0 ? Math.min(FOOT_M, top) : foot;
    const bands = [
      [foot, street, FOOT_SHADE, FOOT_SHADE],
      [street, top, 0.84, 1],
    ] as const;
    outline.forEach((a, i) => {
      const c = outline[(i + 1) % outline.length]!;
      const length = a.distanceTo(c);
      const out = [(c.y - a.y) / length, 0, (c.x - a.x) / length] as const;
      const end = look.end && length > look.end * 3 ? look.end : 0;
      const stretches = [
        [0, end, look.endWall ?? look.wall, BLANK],
        [end, length - end, look.wall, length < look.bay ? BLANK : look.open],
        [length - end, length, look.endWall ?? look.wall, BLANK],
      ] as const;
      for (const [s, e, wall, opening] of stretches) {
        if (e - s < 0.01) continue;
        const [p, q] = [a.clone().lerp(c, s / length), a.clone().lerp(c, e / length)];
        const u = Math.max(1, Math.round((e - s) / look.bay));
        for (const [low, high, dark, light] of bands) {
          if (high === low) continue;
          const v = b.vertex(p, low, out, paint(wall, dark), 0, low / look.storey);
          b.vertex(q, low, out, paint(wall, dark), u, low / look.storey);
          b.vertex(q, high, out, paint(wall, light), u, high / look.storey);
          b.vertex(p, high, out, paint(wall, light), 0, high / look.storey);
          b.index.push(v, v + 1, v + 2, v, v + 2, v + 3);
          share(opening, 4);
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
        diffuseColor.rgb = mix(diffuseColor.rgb, vGlass.rgb * (1.0 + 0.5 * blind * (1.0 - min(1.0, max(wide.x, wide.y)))), pane);`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.35, pane);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= pane * vGlass.a;');
  };
  const mesh = new Mesh(landmarkGeometry(clear), material);
  mesh.name = 'landmarks';
  mesh.renderOrder = -0.5;
  mesh.raycast = () => {};
  return mesh;
}
