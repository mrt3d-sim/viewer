import { MeshLambertMaterial, type Texture } from 'three';
import { grainMap } from '../scene/grain';
import { SHEEN } from './solid';

/** What lies flat in the street, kept in the alpha of its colour as in `solid.ts`: a colour may change, its pattern stays. `plain`: paint, kerbs, soil and grass. */
export const SURFACE = { plain: 0, slabs: 1, asphalt: 2, concrete: 3, worn: 4 } as const;
export type Surface = (typeof SURFACE)[keyof typeof SURFACE];

/** Sizes and strengths by eye (`assumption`). Slabs lie in rows along x, each row half a slab further; a joint that is finer than a pixel gets weaker instead. */
const PATTERNS = /* glsl */ `
  uniform sampler2D grain;
  varying vec2 vAt;

  float slabs(vec2 at) {
    const vec2 SIZE = vec2(0.8, 0.4);
    const vec2 JOINT = 0.005 / SIZE;
    vec2 cell = at / SIZE;
    vec2 wide = fwidth(cell);
    cell.x += 0.5 * mod(floor(cell.y), 2.0);
    vec2 off = 0.5 - abs(fract(cell) - 0.5);
    vec2 joint = clamp((min(off + 0.5 * wide, JOINT) - max(off - 0.5 * wide, -JOINT)) / wide, 0.0, 1.0);
    float shade = fract(sin(dot(floor(cell), vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    float seen = clamp(1.4 - 2.8 * max(wide.x, wide.y), 0.0, 1.0);
    // Within a pixel of its edge a slab has the shade of the next one too.
    seen *= clamp(off.x / wide.x, 0.0, 1.0) * clamp(off.y / wide.y, 0.0, 1.0);
    return (1.0 + 0.32 * shade * seen) * (1.0 - 0.45 * max(joint.x, joint.y));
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
    shader.vertexShader = shader.vertexShader.replace('#include <common>', 'varying vec2 vAt;\n#include <common>').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>${PATTERNS}`)
      .replace('#include <color_fragment>', `diffuseColor.rgb = surface(int(vColor.a + 0.5) - 1, vColor.rgb);\n${SHEEN}`);
  };
  return material;
}
