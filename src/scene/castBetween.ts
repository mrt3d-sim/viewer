import type { DirectionalLight } from 'three';

/** How far under a surface its own shadow starts, against stripes. */
const BIAS_M = 0.028;

/**
 * Lets only what stands between two heights cast a shadow. The shell casts none, so the light would carry the shadows of one
 * floor through to the next. Its near and far planes slope against the floors, so the depth it draws is made the height instead:
 * that falls along every ray too, which is all that comparing depths needs.
 */
export function castBetween(light: DirectionalLight, low: number, high: number): void {
  const { camera } = light.shadow;
  light.updateMatrixWorld();
  light.shadow.updateMatrices(light);
  const toWorld = camera.matrixWorld.elements;
  const projection = camera.projectionMatrix.elements;
  const scale = -2 / (high - low);
  projection[2] = scale * toWorld[1];
  projection[6] = scale * toWorld[5];
  projection[10] = scale * toWorld[9];
  projection[14] = 1 + scale * (toWorld[13] - low);
  light.shadow.bias = -BIAS_M / (high - low);
}
