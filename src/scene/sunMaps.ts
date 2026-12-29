import { Matrix4, ShaderChunk, Vector3, type Camera, type DirectionalLight } from 'three';
import { STREET_Y } from './layout';

/** From the middle of the streets to the light that throws the shadows: all of them and their towers lie before it, however low it stands. */
export const SUN_DISTANCE = 700;
/** Of all buildings and trees of the streets, as the sun sees them at any hour of the year: from here it is 542 m at most to where they end on each side. */
export const MIDDLE = new Vector3(-108, 100, -4);

export interface SunMap {
  /** Half its width, in metres. */
  half: number;
  /** Its middle lies so far before the camera; without it the map holds all of the streets. */
  ahead?: number;
  /** Texels from side to side on a desktop, and on a phone. */
  size: readonly [desktop: number, phone: number];
  /** Its edges are blurred over so many texels. */
  radius: number;
}

/**
 * One map of all the streets, in whose place the station has its own, one round the place one looks at, and one for thin things near by, with texels of 2 cm. For three.js each is a light,
 * of which only the first one shines. Whoever turns or walks has only the small ones drawn again.
 */
export const SUN_MAPS: readonly [SunMap, ...SunMap[]] = [
  { half: 543, size: [2048, 2048], radius: 1 },
  { half: 76, ahead: 48, size: [2048, 1024], radius: 1 },
  { half: 20, ahead: 14, size: [2048, 1024], radius: 1.5 },
];
/** A map goes on in steps of whole texels, so that the shadows in it stay as they are. */
const STEP_TEXELS = 64;

const [spot, right, up, target] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];

/** On the street, so far before the camera, or where it looks at the ground if that is nearer. Who is higher up looks farther. */
function before(camera: Camera, metres: number): Vector3 {
  const { x, y, z } = camera.position;
  const high = Math.max(0, y - STREET_Y);
  camera.getWorldDirection(spot);
  const flat = Math.hypot(spot.x, spot.z) || 1;
  const far = Math.min(metres + high, spot.y < 0 ? (high / -spot.y) * flat : Infinity) / flat;
  return spot.set(x + spot.x * far, Math.min(y, STREET_Y), z + spot.z * far);
}

/** Puts the light of a map where that belongs for this camera; `from`: towards the sun, length 1. Returns whether it has moved. */
export function placeSun(light: DirectionalLight, { half, ahead }: SunMap, from: Vector3, camera: Camera): boolean {
  target.copy(MIDDLE);
  if (ahead !== undefined) {
    const at = before(camera, ahead);
    const step = ((2 * half) / light.shadow.mapSize.x) * STEP_TEXELS;
    // As the camera of the light has them: across the map and up in it.
    right.set(from.z, 0, -from.x).normalize();
    up.crossVectors(from, right);
    target.copy(from).multiplyScalar(MIDDLE.dot(from));
    for (const axis of [right, up]) target.addScaledVector(axis, Math.round(at.dot(axis) / step) * step);
  }
  spot.copy(from).multiplyScalar(SUN_DISTANCE).add(target);
  if (spot.equals(light.position) && target.equals(light.target.position)) return false;
  light.position.copy(spot);
  light.target.position.copy(target);
  light.target.updateMatrixWorld();
  return true;
}

/** Against stripes: so far from its face, and so much nearer to the sun, one asks whether a place lies in the shade. That has to go with the blur of the map, and a shadow begins as far from the foot of what throws it. */
export const biasOf = (half: number, texels: number): { bias: number; normalBias: number } => {
  const texel = (2 * half) / texels;
  return { bias: (-0.5 * texel) / (2 * SUN_DISTANCE), normalBias: 2 * texel };
};

const ASIDE = new Matrix4().set(0, 0, 0, 9, 0, 0, 0, 9, 0, 0, 0, 0, 0, 0, 0, 1);
/** Of a map nobody needs now: every place lies beside it, until it is drawn again. */
export const setAside = (light: DirectionalLight): void => void light.shadow.matrix.copy(ASIDE);
export const isAside = (light: DirectionalLight): boolean => light.shadow.matrix.equals(ASIDE);

const LOOK_UP = 'getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] )';
const MAP = 'NUM_DIR_LIGHT_SHADOWS - 1 - UNROLLED_LOOP_INDEX';

/**
 * three.js would light every surface once for each of these lights: now the first one shines alone, and `sunShadow` says how much of it comes there. It asks the finest map that reaches so far, and towards the
 * edge of that turns into the next one, so nobody sees where one ends. For the materials of all things, so it stands here once and not in each of them.
 */
ShaderChunk.lights_fragment_begin = ShaderChunk.lights_fragment_begin.replace('i < NUM_DIR_LIGHTS;', 'i < 1;').replace(LOOK_UP, 'sunShadow()');
const SUN_SHADOW = /* glsl */ `
  float sunShadow() {
    float left = 1.0;
    float sun = 0.0;
    #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
      vec2 off;
      float share;
      #pragma unroll_loop_start
      for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
        off = abs(vDirectionalShadowCoord[${MAP}].xy - 0.5);
        share = left * (UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS - 1 ? 1.0 - smoothstep(0.38, 0.48, max(off.x, off.y)) : 1.0);
        if (share > 0.0) {
          sun += share * getShadow(directionalShadowMap[${MAP}], directionalLightShadows[${MAP}].shadowMapSize, 1.0, directionalLightShadows[${MAP}].shadowBias, directionalLightShadows[${MAP}].shadowRadius, vDirectionalShadowCoord[${MAP}]);
          left -= share;
        }
      }
      #pragma unroll_loop_end
    #endif
    return sun + left;
  }`;
// Once, also when this file is loaded again while somebody works on it.
if (!ShaderChunk.shadowmap_pars_fragment.includes(SUN_SHADOW)) ShaderChunk.shadowmap_pars_fragment += SUN_SHADOW;
