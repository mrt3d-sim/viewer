import { Color, MeshLambertMaterial, type Texture } from 'three';
import { grainMap, SLABS } from '../scene/grain';
import { GROUND_COLOR } from '../scene/Ground';
import { endInSky } from '../scene/skyLook';
import { SHEEN } from './solid';

/** What lies flat in the street, kept in the alpha of its colour as in `solid.ts`: a colour may change, its pattern stays. `plain`: paint, kerbs, soil and grass. */
export const SURFACE = { plain: 0, slabs: 1, asphalt: 2, concrete: 3, worn: 4 } as const;
export type Surface = (typeof SURFACE)[keyof typeof SURFACE];

/** Sizes and strengths by eye (`assumption`). Slabs lie in rows along x, each row half a slab further. */
const PATTERNS = /* glsl */ `
  uniform sampler2D grain;
  varying vec2 vAt;
  ${SLABS}
  float slabs(vec2 at) {
    const vec2 SIZE = vec2(0.8, 0.4);
    vec2 cell = at / SIZE;
    vec2 wide = fwidth(cell);
    cell.x += 0.5 * mod(floor(cell.y), 2.0);
    return laid(cell, wide, 0.005 / SIZE, 0.32, 0.45);
  }

  vec3 surface(int kind, vec3 color) {
    float fine = texture2D(grain, vAt / 4.3).r - 0.5;
    float soft = texture2D(grain, vAt / 58.0).g - 0.5;
    if (kind == ${SURFACE.slabs}) return color * slabs(vAt) * (1.0 + 0.2 * fine + 0.16 * soft);
    if (kind == ${SURFACE.asphalt}) return color * (1.0 + 0.45 * fine + 0.9 * soft);
    if (kind == ${SURFACE.concrete}) return color * (1.0 + 0.16 * fine + 0.2 * soft - 0.22 * smoothstep(0.06, 0.2, soft));
    if (kind == ${SURFACE.worn}) return mix(color * (1.0 + 0.3 * fine), vec3(0.05), 0.5 * smoothstep(-0.12, 0.3, soft + 0.35 * fine));
    return color;
  }`;

/** For the roads, the pavements and the paint on them, one over the other at one height: the later shape wins, so none can flicker. They come after what stands on them; the offset lifts them off the street of the model while they fade in. */
export function groundMaterial(fade: Texture): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ vertexColors: true, alphaMap: fade, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms['grain'] = { value: grainMap() };
    shader.uniforms['plain'] = { value: new Color(GROUND_COLOR) };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', 'varying vec2 vAt;\n#include <common>').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform vec3 plain;${PATTERNS}`)
      .replace('#include <color_fragment>', `diffuseColor.rgb = surface(int(vColor.a + 0.5) - 1, vColor.rgb);\n${SHEEN}`)
      .replace(
        '#include <alphamap_fragment>',
        `// As if one saw the plain ground through it, which turns into the sky itself.
        float cover = texture2D(alphaMap, vAlphaMapUv).g;
        diffuseColor.rgb = mix(plain, diffuseColor.rgb, 1.0 / (2.0 - cover));
        diffuseColor.a *= cover * (2.0 - cover);`,
      );
  };
  endInSky(material);
  return material;
}
