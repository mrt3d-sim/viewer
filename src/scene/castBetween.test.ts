import { DirectionalLight, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { castBetween } from './castBetween';
import type { Vec3 } from './layout';

/** The light of the rooms (Lighting.tsx), as the renderer uses it for a frame. */
function shadowOf(heights?: readonly [low: number, high: number]) {
  const light = new DirectionalLight();
  light.position.set(8, 30, 6);
  Object.assign(light.shadow.camera, { left: -80, right: 80, top: 80, bottom: -80, near: 1, far: 60 });
  light.shadow.camera.updateProjectionMatrix();
  light.updateMatrixWorld();
  if (heights) castBetween(light, ...heights);
  light.shadow.updateMatrices(light);
  return {
    casts: (at: Vec3) => light.shadow.getFrustum().containsPoint(new Vector3(...at)),
    inMap: (at: Vec3) => new Vector3(...at).applyMatrix4(light.shadow.matrix),
  };
}

describe('castBetween', () => {
  it('takes what stands between the heights all along the station, and nothing over or under it', () => {
    const { casts } = shadowOf([-2, 7.9]);
    for (const x of [-70, 0, 70]) expect([-2.1, -1.9, 1, 7.8, 8, 9].map((y) => casts([x, y, 3]))).toEqual([false, true, true, true, false, false]);
  });

  it('leaves every shadow where the light throws it', () => {
    const [low, high] = [-2, 7.9];
    const { inMap } = shadowOf([low, high]);
    const before = shadowOf();
    const head: Vec3 = [20, 1.7, -3];
    const onFloor: Vec3 = [20 - (1.7 * 8) / 30, 0, -3 - (1.7 * 6) / 30];
    for (const at of [head, onFloor]) {
      expect(inMap(at).x).toBeCloseTo(before.inMap(at).x);
      expect(inMap(at).y).toBeCloseTo(before.inMap(at).y);
      expect(inMap(at).z).toBeCloseTo((high - at[1]) / (high - low));
    }
    expect(inMap(head).x).toBeCloseTo(inMap(onFloor).x);
    expect(inMap(head).y).toBeCloseTo(inMap(onFloor).y);
  });
});
