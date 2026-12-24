import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PerspectiveCamera, Vector3 } from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Vec3 } from '../scene/layout';
import { createCameraDriver, MAX_POLAR, type CameraDriver, type RigControls } from './driver';
import { FLY_IN_MS, PRESET_MS, STREET_MAX_M } from './flight';
import { rotatePose, zoomPose } from './nudge';
import { approach, FLY_IN_START, presetPose, PRESETS, START_VIEW, type CameraPose, type PresetId } from './presets';

// The controls class drei renders (not three's own), resolved through drei's dependency.
const fromDrei = createRequire(resolve(process.cwd(), 'node_modules/@react-three/drei/package.json'));
const esm = resolve(dirname(fromDrei.resolve('three-stdlib')), 'controls/OrbitControls.js');
const { OrbitControls } = (await import(/* @vite-ignore */ pathToFileURL(esm).href)) as {
  OrbitControls: new (camera: PerspectiveCamera) => RigControls & {
    enableDamping: boolean;
    setAzimuthalAngle(v: number): void;
    setPolarAngle(v: number): void;
    dollyOut(scale: number): void;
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
      frame(5000);
      expect(driver.cutaway).toBe(true);
      camera.position.set(-14, 9, 2);
      frame(5016);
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
    expect(driver.goal()).toEqual(to);
    frame(0);
    frame(120);
    expect(driver.flying).toBe(true);
    expect(driver.cutaway).toBe(false);
    frame(260);
    expectAt(to.eye, to.target);
    expect(driver.flying).toBe(false);
  });
});

describe('a street view moved by hand', () => {
  /** Paving 0.45 m under the street datum. */
  const PAVEMENT_Y = 17.55;
  let now: number;

  beforeEach(() => {
    now = 10_000;
  });

  const distance = () => camera.position.distanceTo(controls.target);

  /** Frames with `act` before each; every one must show the street from above the ground, by its entrance. */
  function onStreet(frames: number, act: () => void = () => undefined): void {
    for (let i = 0; i < frames; i++) {
      act();
      frame((now += 16));
      const at = `frame ${i}, eye ${camera.position.toArray().map((v) => v.toFixed(1)).join(' ')}`;
      expect(driver.cutaway, at).toBe(false);
      expect(camera.position.y, at).toBeGreaterThan(PAVEMENT_Y + 1);
      expect(distance(), at).toBeLessThanOrEqual(STREET_MAX_M);
    }
  }

  const pan = (x: number, y: number, z: number) => () => {
    const move = new Vector3(x, y, z);
    camera.position.add(move);
    controls.target.add(move);
  };
  const zoomOut = () => controls.dollyOut(0.95);

  describe.each(['street-a', 'street-b'] as const)('%s', (id) => {
    beforeEach(() => driver.cut(PRESETS[id]));

    it('keeps the street while it tilts to look straight down, and lets it', () => {
      onStreet(200, () => controls.setPolarAngle(0));
      expect(camera.position.x).toBeCloseTo(PRESETS[id].target[0], 1);
      expect(camera.position.y).toBeGreaterThan(29);
    });

    it('stays above the ground when it tilts down to it', () => {
      onStreet(200, () => controls.setPolarAngle(Math.PI));
    });

    it('keeps the street round a full circle, from low and from high', () => {
      for (const polar of [1.5, 0.6]) {
        onStreet(100, () => controls.setPolarAngle(polar));
        for (let i = 0; i < 16; i++) onStreet(20, () => controls.setAzimuthalAngle((i * Math.PI) / 8));
      }
    });

    it.each([
      ['down', 0, -1, 0],
      ['up', 0, 1, 0],
      ['north', 1, 0, 0],
      ['south', -1, 0, 0],
      ['east', 0, 0, 1],
      ['west', 0, 0, -1],
    ] as const)('a pan %s stops by the entrance without turning the view', (_, x, y, z) => {
      const dir = controls.target.clone().sub(camera.position);
      onStreet(200, pan(x, y, z));
      expect(controls.target.clone().sub(camera.position).distanceTo(dir)).toBeLessThan(1e-6);
      const resting = camera.position.clone();
      onStreet(60);
      expect(camera.position.distanceTo(resting)).toBeLessThan(1e-6);
    });

    it('stays above the ground when a zoom toward the cursor pulls the eye down', () => {
      onStreet(200, () => camera.position.add(new Vector3(0, -0.5, 0)));
    });
  });

  it('one long zoom-out stops at the edge, a second one opens the station', () => {
    driver.cut(PRESETS['street-a']);
    onStreet(120, zoomOut);
    expect(distance()).toBeCloseTo(STREET_MAX_M, 3);
    onStreet(60);
    zoomOut();
    frame((now += 16));
    expect(driver.cutaway).toBe(true);
    for (let i = 0; i < 20; i++) {
      zoomOut();
      frame((now += 16));
    }
    expect(distance()).toBeGreaterThan(2 * STREET_MAX_M);
    expect(driver.cutaway).toBe(true);
  });

  it('does not begin over a floor drawn without the pavement', () => {
    for (const drawn of [false, true]) {
      driver = createCameraDriver(camera, controls, () => drawn);
      driver.cut(PRESETS['street-a']);
      expect(driver.street).toBe(drawn);
      expect(driver.cutaway).toBe(!drawn);
    }
  });

  it('stops again after the view came closer in between', () => {
    driver.cut(PRESETS['street-a']);
    onStreet(120, zoomOut);
    onStreet(20, () => controls.dollyOut(1 / 0.95));
    onStreet(60);
    onStreet(120, zoomOut);
  });

  it.each([240, 0])('the buttons obey the same limits (%i ms)', (ms) => {
    driver.cut(PRESETS['street-a']);
    const press = (to: CameraPose) => {
      driver.glide(to, ms);
      for (let i = 0; i < 20; i++) frame((now += 16));
    };
    for (let i = 0; i < 10 && distance() < STREET_MAX_M - 1; i++) press(zoomPose(driver.goal(), 1 / 0.8));
    expect(distance()).toBeCloseTo(STREET_MAX_M, 3);
    expect(driver.cutaway).toBe(false);
    for (let i = 0; i < 24; i++) press(rotatePose(driver.goal(), Math.PI / 12));
    expect(driver.cutaway).toBe(false);
    press(zoomPose(driver.goal(), 1 / 0.8));
    expect(distance()).toBeCloseTo(STREET_MAX_M / 0.8, 3);
    expect(driver.cutaway).toBe(true);
  });

  it('a held minus key stops at the edge too', () => {
    driver.cut(PRESETS['street-a']);
    for (let i = 0; i < 30; i++) {
      driver.glide(zoomPose(driver.goal(), 1 / 0.8), 240);
      onStreet(3);
    }
    onStreet(30);
    expect(distance()).toBeCloseTo(STREET_MAX_M, 3);
  });

  it('goes back to the view it came from without opening the cutaway', () => {
    driver.cut(PRESETS['street-a']);
    onStreet(200, () => controls.setPolarAngle(0.3));
    driver.flyTo(PRESETS['street-a'], PRESET_MS);
    onStreet(PRESET_MS / 16 + 2);
    expectAt(PRESETS['street-a'].eye, PRESETS['street-a'].target);
  });

  it('ends with a cut or a flight to another view, also one above the same entrance', () => {
    const above: CameraPose = { eye: [-172.8, 30, -19], target: [-153.8, 13, -22] };
    driver.cut(PRESETS['street-a']);
    driver.cut(above);
    expect(driver.cutaway).toBe(true);
    driver.cut(PRESETS['street-a']);
    driver.flyTo(above, PRESET_MS);
    for (let i = 0; i < 80; i++) {
      frame((now += 16));
      expect(driver.cutaway).toBe(true);
    }
    expectAt(above.eye, above.target);
  });
});
