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

/** Two shallow holes in the asphalt, beside the wheels of the outer lanes: middle and size in metres (`assumption`). Loose stones lie round them (`litter.ts`). */
export const HOLES = [{ x: -171.5, z: -15.6, r: 0.36 }, { x: -96, z: 14.85, r: 0.42 }] as const;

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
  const vec3 HOLES[${HOLES.length}] = vec3[${HOLES.length}](${HOLES.map(({ x, z, r }) => `vec3(${x.toFixed(2)}, ${(-z).toFixed(2)}, ${r.toFixed(2)})`).join(', ')});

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
  /** On the ground here, the way to the sun. */
  vec2 toSun() { return normalize(vec2(skySun.x, -skySun.z) + 1e-4); }

  /** One slab in 25 has had enough: broken across, sunken a little, or without a corner. within: metres from its middle, which: 0 … 1, its number. */
  float damaged(vec2 within, float which, float bits, float px) {
    vec2 half_ = vec2(0.4, 0.2);
    if (which < 0.012) {
      float turn = 520.0 * which;
      float side = dot(within, vec2(cos(turn), sin(turn))) + 0.09 * bits;
      return (side > 0.0 ? 0.84 : 1.04) * (1.0 - 0.75 * lineAt(abs(side), 0.0035, px));
    }
    if (which < 0.024) {
      // The slabs beside it throw their shadow into it and catch the light on the other side.
      vec2 sun = toSun();
      vec2 near = half_ - within * sign(sun);
      vec2 far = half_ + within * sign(sun);
      float dark = max(abs(sun.x) * (1.0 - smoothstep(0.012, 0.03, near.x)), abs(sun.y) * (1.0 - smoothstep(0.012, 0.03, near.y)));
      return 0.93 - 0.5 * dark + 0.25 * (1.0 - smoothstep(0.004, 0.012, min(far.x, far.y)));
    }
    if (which < 0.04) return 1.0 - 0.6 * (1.0 - smoothstep(0.0, 0.006 + px, length(half_ - within * sign(which - 0.032)) - 0.05 - 0.09 * bits));
    return 1.0;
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
    if (kind == ${SURFACE.grass}) {
      // Dry in patches, and bare where too many walk.
      float worn = mid + 0.9 * soft;
      vec3 turf = mix(color, vec3(0.15, 0.145, 0.05), 0.6 * smoothstep(-0.02, 0.14, worn));
      turf = mix(turf, vec3(0.135, 0.115, 0.085), 0.75 * smoothstep(0.13, 0.17, worn + 0.5 * bits));
      // Tufts, and for who stands on it blades.
      return turf * (1.0 + 1.1 * (texture2D(grain, vAt / 3.1).b - 0.5) + 1.2 * (texture2D(grain, askew / vec2(0.7, 1.6)).b - 0.5) + 0.6 * bits);
    }

    if (kind == ${SURFACE.slabs}) {
      vec2 cell = slabAt(vAt);
      vec2 wide = fwidth(vAt / vec2(0.8, 0.4));
      float tone = laid(cell, wide, 0.005 / vec2(0.8, 0.4), 0.32, 0.45) * (1.0 + 0.24 * fine + 0.5 * speck + 0.12 * soft);
      // Now and then one has been laid anew.
      float which = anyOf(floor(cell) + 40.0) + 0.5;
      tone *= 1.0 + slabSeen(wide) * (which > 0.985 ? 0.3 : which > 0.965 ? -0.22 : 0.0);
      if (px < 0.03) tone *= mix(1.0, damaged((fract(cell) - 0.5) * vec2(0.8, 0.4), which, bits, px), clamp(2.0 - px / 0.015, 0.0, 1.0));
      // Spilt drinks: an edge, darker at the rim. Chewing gum, trodden flat.
      float spill = mid + 0.4 * soft + 0.5 * bits - 0.125;
      tone *= 1.0 - 0.15 * smoothstep(0.0, 0.012, spill) - 0.07 * (1.0 - smoothstep(0.0, 0.02, abs(spill - 0.012)));
      vec2 spot = vAt / 0.47;
      if (px < 0.05 && anyOf(floor(spot)) > 0.36) {
        vec2 at = vec2(0.5) + 0.3 * vec2(anyOf(floor(spot) + 7.0), anyOf(floor(spot) + 3.0));
        tone *= 1.0 - 0.45 * (1.0 - smoothstep(0.035, 0.035 + px / 0.47, distance(fract(spot), at))) * (1.0 - smoothstep(0.02, 0.05, px));
      }
      // Grass comes up in the joints where nobody walks: along the walls and hedges of the street, not on the round island of the pond, and here and there.
      vec2 joint = (0.5 - abs(fract(cell) - 0.5)) * vec2(0.8, 0.4);
      float wild = soft + 0.7 * mid + 0.16 * smoothstep(24.0, 26.5, abs(vAt.y)) * step(-330.0, vAt.x) - 0.2;
      float grass = smoothstep(0.0, 0.06, wild) * (1.0 - smoothstep(0.0, 0.01 + px, min(joint.x, joint.y) - 0.004 - 0.045 * max(0.0, bits + 0.5 * fine))) * clamp(1.5 - px / 0.03, 0.0, 1.0);
      return mix(color * tone, vec3(0.05, 0.085, 0.02) * (1.0 + 1.6 * speck + fine), 0.85 * grass);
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

    // Where its coat has gone lies the asphalt itself, with an edge of flakes: if the colour came through it would look like a shadow.
    if (kind == ${SURFACE.worn}) return mix(color * (1.0 + 0.3 * fine + 0.3 * speck), vec3(0.075, 0.077, 0.08) * (1.0 + 0.5 * fine + 0.55 * speck), 0.95 * smoothstep(0.1, 0.14, 0.4 * mid + 0.4 * bits + 0.9 * fine));

    vec3 rolled = wheels();
    if (kind == ${SURFACE.paint}) {
      float gone = smoothstep(0.05, 0.12, 0.45 * mid + 0.6 * bits + 0.25 * fine + 0.1 * rolled.x);
      return mix(color * (0.92 + 0.2 * fine - 0.1 * rolled.x), mix(vec3(0.052, 0.054, 0.06), vec3(0.258, 0.254, 0.23), rolled.z), 0.85 * gone);
    }

    // What tyres leave runs along the lane: in round spots it would look like the shadow of something.
    float along = texture2D(grain, vec2(vAt.x / 41.0, vAt.y / 1.3)).g - 0.5;
    // Oil has dripped in rows of spots, each no wider than a hand; where many cars stood and waited they ran together.
    float drops = texture2D(grain, askew / 0.7 + 0.53).g - 0.5;
    float oil = smoothstep(0.0, 0.08, drops - 0.5 + 0.28 * rolled.y + 0.55 * mid + 0.45 * soft + 0.2 * fine);
    if (kind == ${SURFACE.concrete}) {
      // Poured in fields of five metres, each with a tone of its own, their joints filled with tar.
      float field = vAt.x / 5.0;
      float tone = 1.0 + 0.2 * fine + 0.4 * speck + 0.18 * mid + 0.1 * soft + 0.12 * anyOf(vec2(floor(field), step(0.0, vAt.y)));
      tone *= 1.0 - (0.2 + 0.5 * along) * rolled.x;
      tone *= 1.0 - 0.36 * oil - 0.08 * rolled.y;
      return mix(color * tone, TAR, 0.75 * lineAt((0.5 - abs(fract(field) - 0.5)) * 5.0, 0.012, px));
    }

    float tone = 1.0 + 0.5 * fine + 0.55 * speck + 0.28 * mid + 0.22 * soft;
    // Tyres polish it, oil stays between them.
    tone *= 1.0 + (0.14 + 0.4 * along) * rolled.x;
    tone *= 1.0 - 0.34 * oil - 0.12 * rolled.y;
    // Mended places: cut out along the road, filled with other asphalt, sealed at the edge.
    vec2 cell = vAt / vec2(14.0, 3.4);
    float which = anyOf(floor(cell)) + 0.5;
    if (which > 0.86) {
      vec2 off = (abs(fract(cell) - 0.5) - vec2(0.1 + 0.28 * fract(which * 37.0), 0.18 + 0.2 * fract(which * 91.0))) * vec2(14.0, 3.4);
      float edge = max(off.x, off.y) + 0.03 * bits;
      tone *= mix(1.0, (which > 0.93 ? 0.86 : 1.2) + 0.5 * fine, 1.0 - smoothstep(0.0, px, edge));
      color = mix(color, TAR / tone, 0.85 * lineAt(abs(edge), 0.025, px));
    }
    // Where the edge of a lane gave way: gravel a hand deep, its rim dark on the side of the sun and light on the other.
    for (int i = 0; i < ${HOLES.length}; i++) {
      vec2 off = (vAt - HOLES[i].xy) / HOLES[i].z;
      if (max(abs(off.x), abs(off.y)) > 2.4) continue;
      float out_ = length(off * vec2(0.62, 1.0)) + 1.3 * bits + 0.4 * drops;
      float gravel = 0.7 * texture2D(grain, vAt / 0.57).b + 0.3 * texture2D(grain, vAt / 0.31).r;
      float rim = smoothstep(0.62, 0.95, out_) * (1.0 - smoothstep(1.0, 1.12, out_)) * dot(normalize(off), -toSun());
      color = mix(color, vec3(0.075, 0.069, 0.06) * (0.35 + 1.5 * gravel) / tone, 1.0 - smoothstep(0.86, 0.94, out_));
      tone *= 1.0 + 0.75 * rim;
    }
    // Cracks, filled with tar.
    float crease = abs(texture2D(grain, vAt / 27.0 + 0.7).g - 0.5 + 0.14 * bits + 0.02 * fine);
    float creased = fwidth(crease);
    float crack = (1.0 - smoothstep(0.0, 0.0028 + creased, crease)) * smoothstep(-0.03, 0.02, mid) * min(1.0, 0.007 / creased);
    return mix(color * tone, TAR, 0.75 * crack);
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
