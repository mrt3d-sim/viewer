import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PerspectiveCamera, Vector3 } from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Vec3 } from '../scene/layout';
import { createCameraDriver, MAX_POLAR, type CameraDriver, type RigControls } from './driver';
import { FLY_IN_MS, PRESET_MS } from './flight';
import { approach, FLY_IN_START, presetPose, PRESETS, START_VIEW, type CameraPose, type PresetId } from './presets';

// The controls class drei renders (not three's own), resolved through drei's dependency.
const fromDrei = createRequire(resolve(process.cwd(), 'node_modules/@react-three/drei/package.json'));
const esm = resolve(dirname(fromDrei.resolve('three-stdlib')), 'controls/OrbitControls.js');
const { OrbitControls } = (await import(/* @vite-ignore */ pathToFileURL(esm).href)) as {
  OrbitControls: new (camera: PerspectiveCamera) => RigControls & {
    enableDamping: boolean;
    setAzimuthalAngle(v: number): void;
  };
};

/** Flatter than MAX_POLAR (about 0.4956π). */
const FLAT_POSE: CameraPose = { eye: [12, 1.7, 2.5], target: [40, 1.3, -5.5] };

let camera: PerspectiveCamera;
let controls: InstanceType<typeof OrbitControls>;
let driver: CameraDriver;

function expectAt(eye: Vec3, target: Vec3): void {
  expect(camera.position.distanceTo(new Vector3(...eye))).toBeLessThan(1e-6);
  expect(controls.target.distanceTo(new Vector3(...target))).toBeLessThan(1e-6);
}

/** One render frame in CameraRig's order: controls first, then the driver. */
function frame(now: number): void {
  controls.update();
  driver.step(now);
}

function land(id: PresetId, ms = PRESET_MS): void {
  driver.flyTo(PRESETS[id], ms);
  for (let now = 0; now <= ms + 32; now += 16) frame(now);
}

beforeEach(() => {
  camera = new PerspectiveCamera(50, 1.6, 0.1, 2000);
  camera.position.set(...FLY_IN_START.eye);
  controls = new OrbitControls(camera);
  controls.enableDamping = true;
  controls.target.set(...FLY_IN_START.target);
  driver = createCameraDriver(camera, controls);
});

describe('createCameraDriver', () => {
  describe('cutaway', () => {
    it('is open before the fly-in, during it and in the overview', () => {
      expect(driver.cutaway).toBe(true);
      driver.flyTo(PRESETS.overview, FLY_IN_MS);
      for (let now = 0; now <= FLY_IN_MS + 16; now += 16) {
        frame(now);
        expect(driver.cutaway, `at ${now}`).toBe(true);
      }
      expect(driver.flying).toBe(false);
    });

    it.each([
      ['overview', 'concourse', false],
      ['overview', 'platform', false],
      ['concourse', 'platform', false],
      ['platform', 'concourse', false],
      ['concourse', 'overview', true],
      ['platform', 'overview', true],
    ] as const)('is open for the whole flight %s to %s, then %s', (from, to, open) => {
      driver.cut(PRESETS[from]);
      driver.flyTo(PRESETS[to], PRESET_MS);
      for (let now = 0; now < PRESET_MS; now += 16) {
        frame(now);
        expect(driver.cutaway, `at ${now}`).toBe(true);
      }
      frame(PRESET_MS);
      expect(driver.cutaway, 'landed').toBe(open);
    });

    it.each([
      ['overview', true],
      ['concourse', false],
      ['platform', false],
    ] as const)('a cut to %s switches at once', (id, open) => {
      driver.cut(PRESETS[id === 'overview' ? 'platform' : 'overview']);
      driver.cut(PRESETS[id]);
      expect(driver.cutaway).toBe(open);
    });

    it.each([
      [0.02, false],
      [0.5, true],
    ])('a flight cancelled at %f follows where the eye is: cutaway %s', (at, open) => {
      driver.cut(PRESETS.platform);
      driver.flyTo(PRESETS.concourse, PRESET_MS);
      frame(0);
      frame(at * PRESET_MS);
      expect(driver.cutaway).toBe(true);
      driver.cancel();
      expect(driver.cutaway).toBe(open);
    });

    it.each([false, true])('stays closed on the walk to the start view (upright phone: %s)', (portrait) => {
      const view = presetPose(START_VIEW, portrait);
      driver.cut(approach(view));
      driver.flyTo(view, FLY_IN_MS);
      for (let now = 0; now <= FLY_IN_MS + 16; now += 16) {
        frame(now);
        expect(driver.cutaway, `at ${now}`).toBe(false);
      }
      expectAt(view.eye, view.target);
    });

    it('follows an orbit out of the station and back in', () => {
      land('concourse');
      camera.position.set(-14, 9, 30);
      expect(driver.cutaway).toBe(true);
      camera.position.set(-14, 9, 2);
      expect(driver.cutaway).toBe(false);
    });

    it.each(['concourse', 'platform'] as const)('choosing %s while there does not open it', (id) => {
      land(id);
      driver.flyTo(PRESETS[id], PRESET_MS);
      frame(5000);
      expect(driver.cutaway).toBe(false);
      expectAt(PRESETS[id].eye, PRESETS[id].target);
    });
  });

  it.each(['overview', 'concourse', 'platform'] as const)('lands exactly on %s and stays there', (id) => {
    land(id);
    expect(driver.flying).toBe(false);
    for (let i = 0; i < 120; i++) frame(3000 + i * 16);
    expectAt(PRESETS[id].eye, PRESETS[id].target);
  });

  it.each(['overview', 'concourse', 'platform'] as const)('cuts exactly to %s', (id) => {
    driver.cut(PRESETS[id]);
    for (let i = 0; i < 120; i++) frame(i * 16);
    expectAt(PRESETS[id].eye, PRESETS[id].target);
  });

  it('widens the polar limit only for a pose that needs it', () => {
    land('overview');
    expect(controls.maxPolarAngle).toBe(MAX_POLAR);
    driver.cut(FLAT_POSE);
    expect(controls.maxPolarAngle).toBeGreaterThan(MAX_POLAR);
    expect(controls.maxPolarAngle).toBeLessThan(Math.PI / 2);
    for (let i = 0; i < 120; i++) frame(i * 16);
    expectAt(FLAT_POSE.eye, FLAT_POSE.target);
    land('platform');
    expect(controls.maxPolarAngle).toBe(MAX_POLAR);
  });

  it('starts the clock on the first frame, not on the request', () => {
    driver.flyTo(PRESETS.overview, FLY_IN_MS);
    frame(5000);
    expectAt(FLY_IN_START.eye, FLY_IN_START.target);
    frame(5000 + FLY_IN_MS - 1);
    expect(driver.flying).toBe(true);
    frame(5000 + FLY_IN_MS);
    expect(driver.flying).toBe(false);
  });

  it('drops leftover orbit momentum', () => {
    land('overview');
    controls.setAzimuthalAngle(1);
    land('concourse');
    for (let i = 0; i < 120; i++) frame(3000 + i * 16);
    expectAt(PRESETS.concourse.eye, PRESETS.concourse.target);
  });

  it('flies back to the same preset after orbiting', () => {
    land('concourse');
    controls.setAzimuthalAngle(1);
    for (let i = 0; i < 60; i++) frame(3000 + i * 16);
    expect(camera.position.distanceTo(new Vector3(...PRESETS.concourse.eye))).toBeGreaterThan(1);
    land('concourse');
    expectAt(PRESETS.concourse.eye, PRESETS.concourse.target);
  });

  it.each([0.1, 0.3, 0.5, 0.7, 0.9])('cancel at %f leaves the camera where it was', (at) => {
    land('platform');
    driver.flyTo(PRESETS.concourse, PRESET_MS);
    frame(0);
    frame(at * PRESET_MS);
    const eye = camera.position.toArray();
    const target = controls.target.toArray();
    driver.cancel();
    for (let i = 0; i < 60; i++) frame(at * PRESET_MS + i * 16);
    expect(driver.flying).toBe(false);
    expectAt(eye, target);
  });

  it('leaves the projection matrices current for the popup tracker', () => {
    driver.flyTo(PRESETS.platform, PRESET_MS);
    frame(0);
    frame(500);
    const expected = camera.matrix.clone();
    expected.compose(camera.position, camera.quaternion, camera.scale).invert();
    camera.matrixWorldInverse.elements.forEach((v, i) => expect(v).toBeCloseTo(expected.elements[i]!, 6));
  });
});

describe('glide', () => {
  it('moves straight to the pose without opening the cutaway inside a room', () => {
    land('platform');
    const to = { eye: [-44, 1.8, 3.5] as Vec3, target: [-30, 1.0, -1] as Vec3 };
    driver.glide(to, 240);
    expect(driver.goal()).toBe(to);
    frame(0);
    frame(120);
    expect(driver.flying).toBe(true);
    expect(driver.cutaway).toBe(false);
    frame(260);
    expectAt(to.eye, to.target);
    expect(driver.flying).toBe(false);
  });
});
