import { useEffect, useMemo } from 'react';
import { DataTexture, LinearFilter, MeshStandardMaterial, NoBlending, Path, Shape, ShapeGeometry, Vector2, type Texture, type WebGLProgramParametersWithUniforms } from 'three';
import { grainMap, SLABS } from './grain';
import { facilityRect, STREET_Y, WELLS, type Rect } from './layout';
import { endInSky } from './skyLook';

/** Under the pavement and the road, whose edges stand on it like kerbs. */
export const GROUND_Y = STREET_Y - 0.8;
export const GROUND_COLOR = '#6F716C';
/** The middle of the street model, how far the ground goes from there, and the share of that where it starts to fade into the horizon (assumption, by eye). */
const CENTRE = { x: -86, z: -20 };
const REACH_M = 700;
const FADE_FROM = 0.35;
const FADE_PX = 128;
/** The stairs, escalators and lifts that come up through it. */
const OPENINGS: readonly Rect[] = [...WELLS, facilityRect('LFT-2'), facilityRect('LFT-3')];

const corners = ({ x: [x0, x1], z: [z0, z1] }: Rect): Vector2[] => [
  new Vector2(x0, -z0),
  new Vector2(x1, -z0),
  new Vector2(x1, -z1),
  new Vector2(x0, -z1),
];

/** Lies in x and −z, as shapes do; the mesh turns it flat. */
export function groundGeometry(): ShapeGeometry {
  const { x, z } = CENTRE;
  const shape = new Shape(corners({ x: [x - REACH_M, x + REACH_M], z: [z - REACH_M, z + REACH_M] }));
  shape.holes = OPENINGS.map((r) => new Path(corners(r)));
  return new ShapeGeometry(shape);
}

/** How much is to be seen that far from the middle: all of it, less from FADE_FROM on, nothing at the edge. */
const fadeAt = (metres: number): number => Math.min(1, Math.max(0, (1 - metres / REACH_M) / (1 - FADE_FROM)));

/** The same for a thing that stands on the ground. */
export const groundFade = (x: number, z: number): number => fadeAt(Math.hypot(x - CENTRE.x, z - CENTRE.z));

/** For a flat shape with metres as texture coordinates, like ShapeGeometry's: x and −z. */
export function fadeMap(): DataTexture {
  const data = new Uint8Array(FADE_PX * FADE_PX * 4);
  for (let i = 0; i < FADE_PX * FADE_PX; i++) {
    const x = ((i % FADE_PX) + 0.5) / FADE_PX - 0.5;
    const y = (Math.floor(i / FADE_PX) + 0.5) / FADE_PX - 0.5;
    data.fill(255 * fadeAt(2 * REACH_M * Math.hypot(x, y)), i * 4, i * 4 + 4);
  }
  const map = new DataTexture(data, FADE_PX, FADE_PX);
  map.magFilter = map.minFilter = LinearFilter;
  map.repeat.setScalar(1 / (2 * REACH_M));
  map.offset.set(0.5 - CENTRE.x / (2 * REACH_M), 0.5 + CENTRE.z / (2 * REACH_M));
  map.needsUpdate = true;
  return map;
}

/** Under the road over the station (`src/world/thamrin.ts`), with some room to its kerbs: from far off one looks under the edge of the pavement. */
export const UNDER_ROAD: Rect = { x: [-290, 94], z: [-15.5, 16] };
/** That road is in the picture, whole: only then the ground under it goes without light, which costs as much as that of the road. */
export const roadOver = { value: false };

/** Only the light goes: the road writes no depth, so that of the ground stays. */
export function darkUnderRoad(shader: WebGLProgramParametersWithUniforms): void {
  const { x, z } = UNDER_ROAD;
  const onFade = (north: number, east: number): string => `vec2(${0.5 + (north - CENTRE.x) / (2 * REACH_M)}, ${0.5 + (CENTRE.z - east) / (2 * REACH_M)})`;
  shader.uniforms.roadOver = roadOver;
  shader.fragmentShader = shader.fragmentShader.replace(
    'void main() {',
    `uniform bool roadOver;
    void main() {
      if (roadOver && all(greaterThan(vAlphaMapUv, ${onFade(x[0], z[1])})) && all(lessThan(vAlphaMapUv, ${onFade(x[1], z[0])}))) {
        gl_FragColor = vec4(0.02, 0.02, 0.02, 1.0);
        return;
      }`,
  );
}

/** What lies beside the roads (`assumption`, by eye): concrete in fields of five metres, larger pieces of it laid at another time, stains with an edge. Far off, where one sees none of it, it has the colour of the ground. */
export function forecourts(shader: WebGLProgramParametersWithUniforms): void {
  shader.uniforms.grain = { value: grainMap() };
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
      uniform sampler2D grain;
      ${SLABS}
      float forecourt(vec2 at) {
        // Turned, so that the noise does not come round again along the street.
        vec2 askew = mat2(0.814, 0.581, -0.581, 0.814) * at;
        float soft = texture2D(grain, askew / 83.0).g - 0.5;
        float mid = texture2D(grain, askew / 19.0 + 0.31).g - 0.5;
        float bits = texture2D(grain, askew / 5.7 + 0.17).g - 0.5;
        float fine = texture2D(grain, at / 4.3).r - 0.5;
        // The pieces end in joints of the fields. As much as the stains darken it, 4 %, it is brighter elsewhere.
        vec2 field = at / 5.0;
        float tone = 1.04 * laid(field, fwidth(field), vec2(0.003), 0.16, 0.5) * (1.0 + 0.24 * anyOf(floor(at / vec2(35.0, 20.0))));
        tone *= 1.0 + 0.3 * soft + 0.24 * mid + 0.24 * fine;
        float spill = mid + 0.5 * soft + 0.5 * bits - 0.13;
        return tone * (1.0 - 0.16 * smoothstep(0.0, 0.015, spill) - 0.06 * (1.0 - smoothstep(0.0, 0.02, abs(spill - 0.012))));
      }`,
    )
    .replace('#include <color_fragment>', `diffuseColor.rgb *= forecourt(vAlphaMapUv * ${(2 * REACH_M).toFixed(1)});`);
}

export function groundMaterial(fade: Texture): MeshStandardMaterial {
  // `transparent` keeps the alpha for the way it ends; nothing shows through it.
  const material = new MeshStandardMaterial({ color: GROUND_COLOR, roughness: 0.95, alphaMap: fade, transparent: true, blending: NoBlending });
  material.onBeforeCompile = (shader) => {
    forecourts(shader);
    darkUnderRoad(shader);
  };
  endInSky(material);
  return material;
}

/**
 * Plain ground round the modelled street, so that a view from above or past its edge does not look into the void beside and
 * under the station. Named like the street of the shell: the cutaway hides it with that. The streets of `src/world` lie on it.
 */
export function Ground() {
  const { geometry, fade, material } = useMemo(() => {
    const fade = fadeMap();
    return { geometry: groundGeometry(), fade, material: groundMaterial(fade) };
  }, []);
  useEffect(
    () => () => {
      geometry.dispose();
      fade.dispose();
      material.dispose();
    },
    [geometry, fade, material],
  );
  return (
    <mesh name="SHELL-street" geometry={geometry} material={material} position={[0, GROUND_Y, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={-2} receiveShadow />
  );
}
