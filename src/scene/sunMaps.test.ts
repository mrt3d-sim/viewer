import { DirectionalLight, PerspectiveCamera, ShaderChunk, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { PRESETS, presetPose, type PresetId } from '../camera/presets';
import { LANDMARK_PARTS } from '../world/landmarks';
import street from '../world/street.json';
import { corners } from '../world/worldGeometry';
import { GROUND_Y } from './Ground';
import { STREET_Y } from './layout';
import { placeSun, SUN_DISTANCE, SUN_MAPS, type SunMap } from './sunMaps';
import { lightFrom } from './timeOfDay';

const HOURS = [330, 360, 450, 540, 720, 900, 1035, 1065].flatMap((minute) => [172, 355].map((day) => [minute, day] as const));

function lightOf({ half, size: [texels] }: SunMap): DirectionalLight {
  const light = new DirectionalLight();
  light.shadow.mapSize.setScalar(texels);
  Object.assign(light.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: 2 * SUN_DISTANCE });
  light.shadow.camera.updateProjectionMatrix();
  return light;
}
function look(eye: readonly [number, number, number], target: readonly [number, number, number]): PerspectiveCamera {
  const camera = new PerspectiveCamera();
  camera.position.set(...eye);
  camera.lookAt(...target);
  camera.updateMatrixWorld();
  return camera;
}
/** Where a place lies in the map as it is drawn: 0 to 1 across, up and deep. */
function inMap(light: DirectionalLight, at: Vector3): Vector3 {
  light.updateMatrixWorld();
  light.shadow.updateMatrices(light);
  // A map drawn with depth turned round would need another way back; the shader has the same numbers.
  return at.clone().applyMatrix4(light.shadow.matrix);
}

it('finds the places in the shaders of three where the light is worked out', () => {
  expect(ShaderChunk.lights_fragment_begin).toContain('i < 1;');
  expect(ShaderChunk.lights_fragment_begin).toContain('sunShadow()');
  expect(ShaderChunk.lights_fragment_begin).not.toContain('getShadow( directionalShadowMap');
  expect(ShaderChunk.shadowmap_pars_fragment.match(/float sunShadow\(\)/g)).toHaveLength(1);
});

describe('the maps of the sun', () => {
  const [wide, ...finer] = SUN_MAPS;

  it('the widest holds every building of the streets, its shadow too, at every hour', () => {
    const light = lightOf(wide);
    const all = [
      ...street.blocks.flatMap(([height, ...ring]) => corners(ring).flatMap(({ x, y }) => [0, height!].map((up) => new Vector3(x, GROUND_Y + up, -y)))),
      ...LANDMARK_PARTS.flatMap(({ top, outline }) => outline.flatMap(({ x, y }) => [0, top].map((up) => new Vector3(x, GROUND_Y + up, -y)))),
    ];
    const outside = HOURS.flatMap(([minute, day]) => {
      placeSun(light, wide, new Vector3(...lightFrom(minute, day)), look([0, 20, 0], [10, 20, 0]));
      return all.filter((at) => inMap(light, at).toArray().some((v) => v < 0 || v > 1)).map((at) => `${minute}: ${at.toArray().map(Math.round).join(' ')}`);
    });
    expect(outside).toEqual([]);
  });

  it.each(finer)('that of $half m to each side has the street before every view, whole up to where the next one takes over', (map) => {
    const light = lightOf(map);
    for (const id of Object.keys(PRESETS) as PresetId[]) {
      const { eye, target } = presetPose(id, false);
      if (eye[1] < STREET_Y || eye[1] > STREET_Y + 8) continue;
      const camera = look(eye, target);
      const way = camera.getWorldDirection(new Vector3()).setY(0).normalize();
      for (const [minute, day] of HOURS) {
        placeSun(light, map, new Vector3(...lightFrom(minute, day)), camera);
        const at = inMap(light, new Vector3(...eye).setY(STREET_Y).addScaledVector(way, map.ahead!));
        expect(Math.max(Math.abs(at.x - 0.5), Math.abs(at.y - 0.5)), `${id} at ${minute}`).toBeLessThan(0.38);
      }
    }
  });

  it.each(finer)('that of $half m goes with the camera in whole texels, so that no shadow in it crawls, and rests in between', (map) => {
    const light = lightOf(map);
    const texels = light.shadow.mapSize.x;
    const from = new Vector3(...lightFrom(450, 363));
    const stone = new Vector3(-180.3, STREET_Y, -17.7);
    let [moved, before] = [0, null as Vector3 | null];
    for (let step = 0; step < 400; step++) {
      const turn = step / 90;
      const x = -192 + step * 0.05;
      const camera = look([x, 19.7, -21.6], [x + Math.cos(turn), 19.7, -21.6 + Math.sin(turn)]);
      if (!placeSun(light, map, from, camera)) continue;
      moved++;
      const now = inMap(light, stone);
      if (before) {
        for (const axis of ['x', 'y'] as const) {
          const gone = (now[axis] - before[axis]) * texels;
          expect(Math.abs(gone - Math.round(gone))).toBeLessThan(0.02);
        }
      }
      before = now;
    }
    expect(moved).toBeGreaterThan(4);
    expect(moved, 'of 400 pictures').toBeLessThan(200);
  });
});
