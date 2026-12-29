import type { IUniform, Material } from 'three';
import { skyAt } from './timeOfDay';

const noon = skyAt(720);
/** The sky of this minute, one for everything that shows it. `Lighting.tsx` sets it; without a clock it is the plain background. */
export const skyUniforms = {
  skyZenith: { value: noon.zenith.clone() },
  skyHorizon: { value: noon.horizon.clone() },
} satisfies Record<string, IUniform>;

export const SKY = /* glsl */ `
  uniform vec3 skyZenith;
  uniform vec3 skyHorizon;
  /** What one sees of the sky that way (length 1). */
  vec3 skyLook(vec3 way) {
    return mix(skyHorizon, skyZenith, pow(clamp(way.y, 0.0, 1.0), 0.4));
  }`;

/**
 * Towards the edge of the world a thing turns into the sky behind it: the alpha of its corners or of its alpha map says how much of it is left. By colour and not by
 * letting the sky through, so that it stays opaque: then nothing behind it shines through, and the graphics chip never works out what it hides.
 */
export function endInSky(material: Material): void {
  const own = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    own.call(material, shader, renderer);
    Object.assign(shader.uniforms, skyUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', 'varying vec3 vWay;\n#include <common>')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvWay = (modelMatrix * vec4(transformed, 1.0)).xyz - cameraPosition;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `varying vec3 vWay;\n${SKY}\n#include <common>`)
      .replace(
        '#include <fog_fragment>',
        `#include <fog_fragment>
        float left = diffuseColor.a / max(opacity, 0.001);
        if (left < 1.0) gl_FragColor.rgb = mix(skyLook(normalize(vWay)), gl_FragColor.rgb, left);
        gl_FragColor.a = opacity;`,
      );
  };
  // three.js tells programs apart by the text of this function, which is now the same for all of them.
  material.customProgramCacheKey = () => `${own.toString()} ends in the sky`;
}
