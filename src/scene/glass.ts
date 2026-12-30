import type { Material } from 'three';

/**
 * As `onBeforeCompile`: three.js thins out what a clear material mirrors as much as its own colour, so that clear glass mirrors next to nothing and cannot be seen. With this the light
 * that it mirrors comes through whole, and only the rest is thinned out, as in a real pane.
 */
export const mirrorWhole: Material['onBeforeCompile'] = (shader) => {
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <opaque_fragment>',
    `float shine = clamp(max(totalSpecular.r, max(totalSpecular.g, totalSpecular.b)), 0.0, 1.0);
    float whole = mix(diffuseColor.a, 1.0, shine);
    outgoingLight = ((outgoingLight - totalSpecular) * diffuseColor.a + totalSpecular) / whole;
    diffuseColor.a = whole;
    #include <opaque_fragment>`,
  );
};

/** The same for a pane that is closed all round and drawn from the front only: its back mirrors as much. */
export const mirrorTwice: Material['onBeforeCompile'] = (shader, gl) => {
  mirrorWhole(shader, gl);
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <lights_physical_fragment>',
    `#include <lights_physical_fragment>
    material.specularColor *= 2.0;
    material.specularColorBlended *= 2.0;`,
  );
};
