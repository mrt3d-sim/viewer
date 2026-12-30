import { Vector2, Vector3, type IUniform, type Material } from 'three';
import { grainMap } from './grain';
import { skyAt } from './timeOfDay';

/** Where the wind blows to, for all that goes with it: in the wet season it comes from the north-west (+x is north, +z east; `assumption`, the same all year). */
export const WIND = new Vector2(-0.6, 0.8);
/** After so many seconds the clouds are where they were: their noise repeats, and in this time each of its three sizes has gone a whole number of times round. */
export const CLOUDS_REPEAT_S = 10_000;

const noon = skyAt(720);
/** The sky of this minute, one for everything that shows it. `Lighting.tsx` sets it; without a clock it is the plain background. */
export const skyUniforms = {
  skyZenith: { value: noon.zenith.clone() },
  skyHorizon: { value: noon.horizon.clone() },
  /** Towards the sun, also while it is under the horizon, and its light, which is gone when it is far under it. */
  skySun: { value: new Vector3(0, 1, 0) },
  skySunColor: { value: noon.sunColor.clone() },
  /** How much of the light on the clouds is that of the sun: 1 by day, 0 by night, when hardly any show. */
  skyDay: { value: 1 },
  /** Seconds. */
  skyTime: { value: 0 },
} satisfies Record<string, IUniform>;

/** What a shader with `SKY` needs. Its noise is asked for here, or a worker would make it for everybody who only reads this file. */
export const withSky = (uniforms: Record<string, IUniform>): void => void Object.assign(uniforms, skyUniforms, { skyNoise: { value: grainMap() } });

/**
 * `skyLook`: what one sees of the sky that way (length 1): the air, a glow round the sun, and clouds from the soft noise of `grain.ts` in three sizes on a plane far up, lit from the side of the
 * sun. The sizes of the noise are given and not left to the chip, because windows ask from within a branch. Forms and strengths by eye (`assumption`).
 */
export const SKY = /* glsl */ `
  uniform vec3 skyZenith;
  uniform vec3 skyHorizon;
  uniform vec3 skySun;
  uniform vec3 skySunColor;
  uniform float skyDay;
  uniform float skyTime;
  uniform sampler2D skyNoise;
  /** How much of what lies behind them the clouds hide, set by the last skyLook. */
  float skyCover;
  vec3 skyAir(float up) {
    // Level at first: a sky that turns blue at once draws a line where the ground ends.
    return mix(skyHorizon, skyZenith, pow(clamp(up, 0.0, 1.0), 0.4) * smoothstep(0.0, 0.16, up));
  }
  float skyCloudAt(vec2 at, float blur) {
    vec2 gone = vec2(${(WIND.x * 0.0005).toFixed(6)}, ${(WIND.y * 0.0005).toFixed(6)}) * skyTime;
    return 0.56 * textureLod(skyNoise, at * 0.055 - gone, blur).g
      + 0.29 * textureLod(skyNoise, at * 0.17 + 0.37 - gone * 3.0, blur).g
      + 0.15 * textureLod(skyNoise, at * 0.62 + 0.13 - gone * 10.0, blur).g;
  }
  vec3 skyLook(vec3 way) {
    float up = clamp(way.y, 0.0, 1.0);
    float near = max(dot(way, skySun), 0.0);
    // A low sun turns the air on its side to gold.
    float low = 1.0 - smoothstep(0.1, 0.5, skySun.y);
    float glow = pow(near, mix(5.0, 3.5, low));
    vec3 air = skyAir(up) * (1.0 - low * skyDay * glow * vec3(0.0, 0.16, 0.45)) + skySunColor * (mix(0.1, 0.42, low) * glow + 0.3 * pow(near, 60.0));
    vec2 at = way.xz / (up + 0.12);
    float blur = clamp(2.5 - 12.0 * up, 0.0, 2.5);
    float much = skyCloudAt(at, blur);
    skyCover = (0.35 + 0.57 * skyDay) * smoothstep(0.445, 0.585, much) * smoothstep(0.03, 0.22, up);
    float lit = clamp(0.55 + 6.0 * (much - skyCloudAt(at + 0.35 * normalize(skySun.xz + 1e-4), blur)), 0.0, 1.0);
    vec3 dark = mix(skyHorizon, skyZenith, 0.3) * 0.86;
    // By night only the city lights them, from below: as bright as the air over the roofs.
    vec3 cloud = mix(dark, mix(vec3(1.0), skySunColor, 0.3 + 0.25 * low), skyDay * lit * (1.0 - 0.35 * smoothstep(0.6, 0.75, much)));
    return mix(air, cloud, skyCover);
  }`;

/**
 * `mirrorWay`: where the light comes from that one sees in something smooth, and in its alpha how much of it the thing gives back. `mirrored`: that light, of the sky or of the street and the houses
 * under it, and in its alpha how much this takes from the thing's own colour. `seen` goes to the eye and `facing` out of the face, both as the camera has them; `share`: how much it mirrors seen
 * straight on. Comes after `common` and `SKY`.
 */
export const MIRRORED = /* glsl */ `
  vec4 mirrorWay(vec3 seen, vec3 facing, float share) {
    share += (0.9 - share) * pow(1.0 - clamp(dot(seen, facing), 0.0, 1.0), 4.0);
    return vec4(transformDirectionByInverseViewMatrix(reflect(-seen, facing), viewMatrix), share);
  }
  vec4 mirrored(vec3 seen, vec3 facing, float share) {
    vec4 way = mirrorWay(seen, facing, share);
    vec3 street = skyHorizon * mix(0.12, 0.36, smoothstep(-0.25, 0.12, way.y));
    return vec4(way.a * mix(street, skyLook(way.xyz), smoothstep(0.0, 0.22, way.y)), way.a);
  }`;

/**
 * Towards the edge of the world a thing turns into the sky behind it: the alpha of its corners or of its alpha map says how much of it is left. By colour and not by
 * letting the sky through, so that it stays opaque: then nothing behind it shines through, and the graphics chip never works out what it hides.
 * `far`: how much of the whole thing is left, for something that comes from far off.
 */
export function endInSky(material: Material, far: IUniform<number> = { value: 1 }): void {
  const own = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    own.call(material, shader, renderer);
    withSky(shader.uniforms);
    shader.uniforms['far'] = far;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', 'varying vec3 vWay;\n#include <common>')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvWay = (modelMatrix * vec4(transformed, 1.0)).xyz - cameraPosition;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `varying vec3 vWay;\nuniform float far;\n${SKY}\n#include <common>`)
      .replace(
        '#include <fog_fragment>',
        `#include <fog_fragment>
        float left = far * diffuseColor.a / max(opacity, 0.001);
        if (left < 1.0) gl_FragColor.rgb = mix(skyLook(normalize(vWay)), gl_FragColor.rgb, left);
        gl_FragColor.a = opacity;`,
      );
  };
  // three.js tells programs apart by the text of this function, which is now the same for all of them.
  material.customProgramCacheKey = () => `${own.toString()} ends in the sky`;
}
