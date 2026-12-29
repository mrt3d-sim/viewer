import { Color, MeshLambertMaterial, type Texture, type Vector3 } from 'three';
import { grainMap, SLABS } from '../scene/grain';
import { GROUND_COLOR } from '../scene/Ground';
import { endInSky } from '../scene/skyLook';
import { SHEEN } from './solid';

/** What lies flat in the street, kept in the alpha of its colour as in `solid.ts`: a colour may change, its pattern stays. `plain`: kerbs, soil and water. */
export const SURFACE = { plain: 0, slabs: 1, asphalt: 2, concrete: 3, worn: 4, paint: 5, tactile: 6, grass: 7 } as const;
export type Surface = (typeof SURFACE)[keyof typeof SURFACE];

/** From south to north the traffic drives over these x: what `laneMap` covers. */
export const LANES_X = { from: -600, to: 300 } as const;

/**
 * All that use leaves on the ground, sizes and strengths by eye (`assumption`). A stain has an edge and spots in it: a soft dark patch would look like the shadow of something that is not there.
 * `px`: metres of ground in a pixel. What gets finer than that fades, or it would flicker.
 */
const PATTERNS = /* glsl */ `
  uniform sampler2D grain;
  uniform sampler2D lanes;
  uniform vec3 wheel;
  varying vec2 vAt;
  ${SLABS}
  const vec3 TAR = vec3(0.026, 0.027, 0.029);

  /** Slabs lie in rows along x, each row half a slab further. */
  vec2 slabAt(vec2 at) {
    vec2 cell = at / vec2(0.8, 0.4);
    cell.x += 0.5 * mod(floor(cell.y), 2.0);
    return cell;
  }
  /** A line so wide, as dark as the share of the pixel that it takes. */
  float lineAt(float away, float halfWide, float px) {
    return (1.0 - smoothstep(halfWide, halfWide + px, away)) * min(1.0, 2.0 * halfWide / px);
  }
  /** x: how much wheels roll here, y: how much drips between them, z: 1 in the lane of the buses, which is of concrete. */
  vec3 wheels() {
    vec4 at = texture2D(lanes, vec2((vAt.x - ${LANES_X.from.toFixed(1)}) / ${(LANES_X.to - LANES_X.from).toFixed(1)}, vAt.y > 0.0 ? 0.25 : 0.75));
    vec3 off = abs(at.xyz + vAt.y) * at.w;
    vec3 roll = off - wheel;
    roll = exp(-roll * roll / 0.045);
    vec3 drip = exp(-off * off / 0.1);
    return vec3(max(roll.x, max(roll.y, roll.z)), max(drip.x, max(drip.y, drip.z)), step(off.x, 2.0));
  }

  vec3 surface(int kind, vec3 color) {
    if (kind == ${SURFACE.plain}) return color;
    float px = 0.5 * (fwidth(vAt.x) + fwidth(vAt.y));
    // Turned, so that nobody who looks along a lane sees the noise come round again.
    vec2 askew = mat2(0.814, 0.581, -0.581, 0.814) * vAt;
    float fine = texture2D(grain, vAt / 4.3).r - 0.5;
    float bits = texture2D(grain, askew / 5.7 + 0.17).g - 0.5;
    float mid = texture2D(grain, askew / 15.0 + 0.31).g - 0.5;
    float soft = texture2D(grain, vAt / 58.0).g - 0.5;
    // The grain of the stone itself, for who stands on it.
    float speck = px < 0.012 ? (texture2D(grain, vAt / 0.9).r - 0.5) * (1.0 - smoothstep(0.004, 0.012, px)) : 0.0;
    if (kind == ${SURFACE.grass}) return color * (1.0 + 1.1 * (texture2D(grain, vAt / 3.1).b - 0.5) + 0.5 * mid + 0.4 * soft);

    if (kind == ${SURFACE.slabs}) {
      vec2 cell = slabAt(vAt);
      vec2 wide = fwidth(vAt / vec2(0.8, 0.4));
      float tone = laid(cell, wide, 0.005 / vec2(0.8, 0.4), 0.32, 0.45) * (1.0 + 0.24 * fine + 0.5 * speck + 0.12 * soft);
      // Now and then one has been laid anew.
      float which = anyOf(floor(cell) + 40.0) + 0.5;
      tone *= 1.0 + slabSeen(wide) * (which > 0.985 ? 0.3 : which > 0.965 ? -0.22 : 0.0);
      // Spilt drinks: an edge, darker at the rim. Chewing gum, trodden flat.
      float spill = mid + 0.4 * soft + 0.5 * bits - 0.125;
      tone *= 1.0 - 0.15 * smoothstep(0.0, 0.012, spill) - 0.07 * (1.0 - smoothstep(0.0, 0.02, abs(spill - 0.012)));
      vec2 spot = vAt / 0.47;
      if (px < 0.05 && anyOf(floor(spot)) > 0.36) {
        vec2 at = vec2(0.5) + 0.3 * vec2(anyOf(floor(spot) + 7.0), anyOf(floor(spot) + 3.0));
        tone *= 1.0 - 0.45 * (1.0 - smoothstep(0.035, 0.035 + px / 0.47, distance(fract(spot), at))) * (1.0 - smoothstep(0.02, 0.05, px));
      }
      return color * tone;
    }

    if (kind == ${SURFACE.tactile}) {
      vec2 cell = vAt / 0.3;
      vec2 knob = fract(vAt / 0.06) - 0.5;
      float near = 1.0 - smoothstep(0.012, 0.03, px);
      float up = near * (1.0 - smoothstep(0.26, 0.26 + px / 0.06, length(knob)));
      float dirt = smoothstep(-0.02, 0.05, mid + 0.7 * bits);
      // Between the knobs, where no sole comes, it stays.
      return mix(color * (0.94 + 0.1 * up + 0.25 * fine), vec3(0.16, 0.13, 0.08), dirt * mix(0.16, 0.34, near * (1.0 - up))) * laid(cell, fwidth(cell), vec2(0.012), 0.12, 0.4);
    }

    if (kind == ${SURFACE.worn}) return mix(color * (1.0 + 0.3 * fine + 0.3 * speck), vec3(0.05), 0.62 * smoothstep(0.02, 0.1, 0.5 * mid + 0.55 * bits + 0.4 * fine));

    vec3 rolled = wheels();
    if (kind == ${SURFACE.paint}) {
      float gone = smoothstep(0.05, 0.12, 0.45 * mid + 0.6 * bits + 0.25 * fine + 0.1 * rolled.x);
      return mix(color * (0.92 + 0.2 * fine - 0.1 * rolled.x), mix(vec3(0.052, 0.054, 0.06), vec3(0.258, 0.254, 0.23), rolled.z), 0.85 * gone);
    }

    // Oil has dripped in rows of spots that ran together; most of it where they stand and wait.
    float oil = smoothstep(0.0, 0.03, 0.6 * rolled.y - 0.66 + bits + 0.6 * mid + 0.4 * soft + 0.15 * fine);
    if (kind == ${SURFACE.concrete}) {
      // Poured in fields of five metres, each with a tone of its own, their joints filled with tar.
      float field = vAt.x / 5.0;
      float tone = 1.0 + 0.2 * fine + 0.4 * speck + 0.18 * mid + 0.1 * soft + 0.12 * anyOf(vec2(floor(field), step(0.0, vAt.y)));
      tone *= 1.0 - (0.2 + 0.5 * bits) * rolled.x;
      tone *= 1.0 - 0.36 * oil - 0.08 * rolled.y;
      return mix(color * tone, TAR, 0.75 * lineAt((0.5 - abs(fract(field) - 0.5)) * 5.0, 0.012, px));
    }

    float tone = 1.0 + 0.5 * fine + 0.55 * speck + 0.28 * mid + 0.22 * soft;
    // Tyres polish it, oil stays between them.
    tone *= 1.0 + (0.14 + 0.4 * bits) * rolled.x;
    tone *= 1.0 - 0.34 * oil - 0.12 * rolled.y;
    // Mended places: cut out along the road, filled with other asphalt, sealed at the edge.
    vec2 cell = vAt / vec2(14.0, 3.4);
    float which = anyOf(floor(cell)) + 0.5;
    if (which > 0.86) {
      vec2 off = (abs(fract(cell) - 0.5) - vec2(0.1 + 0.28 * fract(which * 37.0), 0.18 + 0.2 * fract(which * 91.0))) * vec2(14.0, 3.4);
      float edge = max(off.x, off.y) + 0.03 * bits;
      tone *= mix(1.0, (which > 0.93 ? 0.72 : 1.22) + 0.4 * fine, 1.0 - smoothstep(0.0, px, edge));
      color = mix(color, TAR / tone, 0.7 * lineAt(abs(edge), 0.02, px));
    }
    // Cracks, filled with tar.
    float crease = abs(texture2D(grain, vAt / 27.0 + 0.7).g - 0.5 + 0.14 * bits + 0.02 * fine);
    float creased = fwidth(crease);
    float crack = (1.0 - smoothstep(0.0, 0.0022 + creased, crease)) * smoothstep(0.0, 0.05, mid) * min(1.0, 0.004 / creased);
    return mix(color * tone, TAR, 0.7 * crack);
  }`;

/** For the roads, the pavements and the paint on them, one over the other at one height: the later shape wins, so none can flicker. They come after what stands on them; the offset lifts them off the street of the model while they fade in. `lanes` and `wheel`: see `laneMap.ts`. */
export function groundMaterial(fade: Texture, lanes: Texture, wheel: Vector3): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ vertexColors: true, alphaMap: fade, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms['grain'] = { value: grainMap() };
    shader.uniforms['lanes'] = { value: lanes };
    shader.uniforms['wheel'] = { value: wheel };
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
