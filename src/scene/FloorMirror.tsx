import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { PMREMGenerator, Vector3, type FogExp2, type IUniform, type Light, type Mesh, type MeshStandardMaterial, type Object3D, type Scene, type Texture, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import { cutawayActive } from './cutaway';
import { grainMap, SLABS } from './grain';
import { PSD_Z, type Vec3 } from './layout';
import { ENV_INTENSITY } from './Lighting';
import { useReducedMotion } from './useReducedMotion';
import { COME_MS } from './warmUp';

/** A room whose floor mirrors it. Places, walls and gloss are chosen by eye (`assumption`). */
interface Room {
  /** The material of its floor. */
  floor: string;
  /** Where its picture is taken. */
  eye: Vec3;
  /** The box the reflection is bent to: its walls, and the height of its lamps. */
  low: Vec3;
  high: Vec3;
  /** Its wall at the low end of x is open below this z: there the room goes on, lamps and all, as far as `x`. */
  opening?: { z: number; x: number };
  /** Along x the walls of the room look the same again after so many metres, its ceiling everywhere, and both the same both ways: only the half of the picture towards +x is used, for the whole length. */
  repeat?: number;
  roughness: number;
  /** What the picture shows: what is built there. No people, trains, columns or loose things. The screen doors stay as they stand at that moment. */
  parts: ReadonlySet<string>;
  /** Tiles that the texture of the floor does not have. */
  tiles: boolean;
  picture: IUniform<Texture | null>;
  /** What the light of the floor was when the picture was taken: when the station is dimmed, the reflection is too. */
  light: IUniform<number>;
}

/** A real lamp is far brighter than a screen can show: this many times as bright it shows on the floor. */
const LAMP = 13;
/** Of all else in the room the floor shows this much: with all of it the floors get pale, and one sees less of their tiles. */
const REST = 0.6;
/** Metres. The tiles of both floors, joints on whole ones. */
const TILE_M = 0.6;

export const ROOMS: readonly Room[] = [
  {
    floor: 'mat.floor-concourse@concourse',
    eye: [-3.8, 9.7, -5],
    low: [-49.7, 8, -9.7],
    // As high as the straight lamps; only the arches of the vaults are higher.
    high: [52, 11.07, 9.7],
    // The corridor.
    opening: { z: -3, x: -140.3 },
    roughness: 0.13,
    parts: new Set(['SHELL-concourse-ceiling', 'SHELL-concourse-walls', 'SHELL-passage-ceiling', 'SHELL-passage-walls', 'SHELL-led-strips', 'SHELL-kiosks', 'SHELL-wells']),
    tiles: false,
    picture: { value: null },
    light: { value: 1 },
  },
  {
    floor: 'mat.floor-platform@platform',
    // The middle of a pair of doors, and no stairs for the 30 m to the end.
    eye: [32.5, 1.7, 0],
    // From screen door to screen door: farther off, their posts would jump where the picture starts again.
    low: [-80, 0, PSD_Z[1]],
    high: [80, 3.4, PSD_Z[2]],
    repeat: 5,
    roughness: 0.15,
    parts: new Set(['SHELL-platform-ceiling', 'SHELL-platform-walls', 'SHELL-baffles', 'SHELL-led-strips', 'psd']),
    tiles: true,
    picture: { value: null },
    light: { value: 1 },
  },
];

/**
 * What has large faces of steel mirrors its room as soon as the picture of that is there: the environment has lamps as large as a car, which made a train white in one
 * place and black in the next. So bright by eye (`assumption`).
 */
const mirrorRoom = ({ picture }: Room, bright: number) => (material: MeshStandardMaterial): void => {
  Object.defineProperty(material, 'envMap', { get: () => picture.value });
  material.envMapIntensity = bright;
};
export const mirrorHall = mirrorRoom(ROOMS[0]!, 0.6);
export const mirrorPlatform = mirrorRoom(ROOMS[1]!, 1.3);

/** How much of the reflection is there, 0 … 1. */
const shine = { value: 0 };

const vec3 = (v: Vec3): string => `vec3(${v.map((n) => n.toFixed(3)).join(', ')})`;
const vec2 = ([x, , z]: Vec3): string => `vec2(${x.toFixed(3)}, ${z.toFixed(3)})`;

const mirror = ({ eye, low, high, opening, repeat, roughness }: Room): string => /* glsl */ `
  uniform samplerCube roomPicture;
  uniform float roomLight;
  uniform float shine;
  uniform sampler2D grain;
  varying vec4 vRoom;
  ${SLABS}
  float tiles() {
    vec2 cell = vRoom.xz / ${TILE_M};
    float fine = texture2D(grain, vRoom.xz / 2.9).r - 0.5;
    // The joints along the platform are the wider ones.
    return laid(cell, fwidth(cell), vec2(0.0015, 0.0025) / ${TILE_M}, 0.07, 0.35) * (1.0 + 0.06 * fine);
  }

  vec3 look(vec3 to, float far) {
    // The roughness of a level of the picture as in PMREMGenerator, for something as far off as here: what is farther from the place of the picture is smaller in it.
    return textureLod(roomPicture, to, clamp(${(5 * roughness * (2 - roughness)).toFixed(2)} + 0.45 * log2(far / length(to)), 0.0, 5.0)).rgb * ${REST};
  }

  vec3 mirrored() {
    vec2 cell = vRoom.xz / ${TILE_M};
    // Each tile leans by up to 0.3 degrees, so that the light breaks at the joints.
    vec2 lean = 0.0105 * slabSeen(fwidth(cell)) * vec2(anyOf(floor(cell)), anyOf(floor(cell) + 17.0));
    vec3 way = reflect(normalize(vRoom.xyz - cameraPosition), normalize(vec3(lean.x, 1.0, lean.y)));
    way.y = max(way.y, 0.002);
    vec3 low = ${vec3(low)};
    vec3 high = ${vec3(high)};
    vec3 at = clamp(vRoom.xyz, low + 0.01, high - 0.01);
    ${opening ? `if (way.x < 0.0 && at.z + (low.x - at.x) / way.x * way.z < ${opening.z.toFixed(1)}) low.x = ${opening.x.toFixed(1)};` : ''}
    vec3 walls = (mix(low, high, step(0.0, way)) - at) / way;
    float far = min(min(walls.x, walls.y), walls.z);
    vec3 to = at + far * way - ${vec3(eye)};
    ${
      repeat
        ? `
    // The picture of the ceiling goes along with the place that mirrors it. That of the walls stays where they are: halfway to the next one it passes into that, or a seam would show.
    if (far == walls.y) return look(vec3(abs(far * way.x), to.yz), far);
    float nth = (at.x - ${eye[0].toFixed(3)}) / ${repeat.toFixed(1)};
    vec2 x = abs(to.x - ${repeat.toFixed(1)} * (floor(nth) + vec2(0.0, 1.0)));
    return mix(look(vec3(x.x, to.yz), far), look(vec3(x.y, to.yz), far), smoothstep(0.3, 0.7, fract(nth)));`
        : 'return look(to, far);'
    }
  }`;

/** Gives the floors among the materials with a light map their gloss, and that of the platform its tiles. To be called before their shaders are built. */
export function polishFloors(lit: readonly MeshStandardMaterial[]): void {
  for (const room of ROOMS) {
    for (const material of lit) {
      if (material.name !== room.floor) continue;
      material.customProgramCacheKey = () => room.floor;
      material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, { roomPicture: room.picture, roomLight: room.light, shine, grain: { value: grainMap() } });
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', 'varying vec4 vRoom;\n#include <common>')
          .replace(
            '#include <begin_vertex>',
            // The edges of the platform and the beds of the tracks are of the same material.
            `#include <begin_vertex>
            vRoom.xyz = (modelMatrix * vec4(position, 1.0)).xyz;
            vRoom.w = step(0.5, normal.y) * step(${(room.low[1] - 0.1).toFixed(1)}, vRoom.y);`,
          );
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>${mirror(room)}`)
          .replace('#include <color_fragment>', room.tiles ? '#include <color_fragment>\ndiffuseColor.rgb *= mix(1.0, tiles(), vRoom.w);' : '#include <color_fragment>')
          .replace(
            '#include <roughnessmap_fragment>',
            // The floor goes on into the passages, and slowly gets as matt there as it was: over 3 m, and over 12 m along the corridor, where the lamps go on too.
            `#include <roughnessmap_fragment>
            vec2 beside = max(${vec2(room.low)} - vRoom.xz, vRoom.xz - ${vec2(room.high)}) / vec2(12.0, 3.0);
            float gloss = shine * vRoom.w * (1.0 - smoothstep(0.0, 1.0, max(beside.x, beside.y)));
            roughnessFactor = mix(roughnessFactor, ${room.roughness.toFixed(2)}, gloss);`,
          )
          .replace(
            '#include <lights_fragment_maps>',
            // The light map holds all light but the reflection, and lights as much less as that takes.
            `irradiance += texture2D(lightMap, vLightMapUv).rgb * lightMapIntensity * (1.0 - 0.14 * gloss);
            if (gloss > 0.0) radiance += mirrored() * gloss * lightMapIntensity / roomLight;`,
          )
          // The one light of the station is no lamp: nobody may see it on the floor.
          .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular *= 1.0 - gloss;');
      };
    }
  }
}

function materialsOf(root: Object3D, name?: string): MeshStandardMaterial[] {
  const found = new Set<MeshStandardMaterial>();
  root.traverse((o) => {
    for (const m of [(o as Mesh).material ?? []].flat() as MeshStandardMaterial[]) if (!name || m.name === name) found.add(m);
  });
  return [...found];
}

/** Runs `draw` with only that in the scene that is built in the room, in its own light, whatever the view shows right now. */
function alone(gl: WebGLRenderer, scene: Scene, { parts }: Room, draw: () => void): void {
  const undo: (() => void)[] = [];
  const set = <T extends object, K extends keyof T>(o: T, key: K, value: T[K]): void => {
    const was = o[key];
    o[key] = value;
    undo.push(() => (o[key] = was));
  };
  const keep = (o: Object3D): boolean => {
    const on = parts.has(o.name) || (o as Light).isLight === true || o.children.map(keep).includes(true);
    set(o, 'visible', on);
    return on;
  };
  keep(scene);
  for (const light of scene.getObjectsByProperty('isLight', true) as Light[]) set(light, 'intensity', 0);
  for (const lamp of materialsOf(scene, 'mat.led-strip')) set(lamp, 'emissiveIntensity', (lamp.emissiveIntensity * LAMP) / REST);
  if (scene.fog) set(scene.fog as FogExp2, 'density', 0);
  // Matt, or steel and glass show the light panels of the environment, which this station does not have: the sill of an open screen door lay on the floor as a white patch.
  for (const material of materialsOf(scene)) if (material.roughness < 1) set(material, 'roughness', 1);
  set(scene, 'environmentIntensity', ENV_INTENSITY);
  set(gl.shadowMap, 'autoUpdate', false);
  try {
    draw();
  } finally {
    for (const back of undo.reverse()) back();
  }
}

/**
 * The floors of the hall and of the platform mirror their room: each has one picture of it, taken here once its light is there. Nothing waits
 * for it. Where a view opens the ceiling there are no lamps to mirror.
 */
export function FloorMirror({ shell }: { shell: Object3D }) {
  const get = useThree((s) => s.get);
  const reduced = useReducedMotion();
  const steps = useRef<(() => void)[]>([]);

  useEffect(() => {
    const { gl, scene } = get();
    const pmrem = new PMREMGenerator(gl);
    const pictures: WebGLRenderTarget[] = [];
    steps.current = [
      ...ROOMS.flatMap((room) =>
        materialsOf(shell, room.floor).map((floor) => () => {
          alone(gl, scene, room, () => pictures.push(pmrem.fromScene(scene, 0, 0.05, 200, { position: new Vector3(...room.eye) })));
          room.picture.value = pictures.at(-1)!.texture;
          room.light.value = floor.lightMapIntensity;
        }),
      ),
      () => pmrem.dispose(),
    ];
    return () => {
      steps.current = [];
      shine.value = 0;
      for (const room of ROOMS) room.picture.value = null;
      for (const picture of pictures) picture.dispose();
      pmrem.dispose();
    };
  }, [shell, get]);

  useFrame((_, delta) => {
    const open = cutawayActive();
    if (steps.current.length > 0) {
      if (!open) steps.current.shift()!();
      return;
    }
    const step = reduced.current ? 1 : (delta * 1000) / COME_MS;
    shine.value = Math.min(1, Math.max(0, shine.value + (open ? -step : step)));
  });
  return null;
}
