import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { VOIDS, WELLS, type Rect, type Vec3 } from '../scene/layout';
import { easeInOutCubic, flightPath, FLY_IN_MS, PRESET_MS, roomOf, shaftOf, streetAt } from './flight';
import { approach, FLY_IN_START, presetPose, PRESETS, SAFE_Y, type CameraPose, type PresetId } from './presets';

const { overview, concourse, platform } = PRESETS;
const SAMPLES = 1500;

function sample(from: CameraPose, to: CameraPose): CameraPose[] {
  const path = flightPath(from, to);
  return Array.from({ length: SAMPLES + 1 }, (_, i) => path(i / SAMPLES));
}

const near = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[2] - b[2]) < 0.5;

/**
 * Eyes inside a slab of the box (x −256.8…143.2, |z| < 10): B2 ceiling to B1 floor, and the B1 ceiling up to
 * the street. The vertical leg over or under an end of the flight does not count: an eye that starts in a
 * slab, or in a passage, goes straight up (see flight.ts climb).
 */
function inSlab(poses: CameraPose[], ends: Vec3[] = []): Vec3[] {
  return poses
    .map((p) => p.eye)
    .filter((eye) => {
      const [x, y, z] = eye;
      if (x <= -256.8 || x >= 143.2 || Math.abs(z) >= 10) return false;
      if (ends.some((e) => near(e, eye))) return false;
      return (y > 4.95 && y < 8) || (y > 12.5 && y < 18);
    });
}

const IDS = Object.keys(PRESETS) as PresetId[];
const pairs: [string, CameraPose, CameraPose][] = [
  ['fly-in', FLY_IN_START, overview],
  ...IDS.flatMap((a) => IDS.filter((b) => b !== a).map((b) => [`${a} to ${b}`, PRESETS[a], PRESETS[b]] as [string, CameraPose, CameraPose])),
];

describe('presets', () => {
  it('holds the layout v2 report and owner review v2 poses', () => {
    expect(PRESETS).toEqual({
      overview: { eye: [-150, 60, -55], target: [-56.8, 6, 0] },
      'floor-street': { eye: [-262, 60, 22], target: [-150, 18, -5] },
      'floor-concourse': { eye: [-86, 50, -39], target: [-22, 8, 0] },
      'floor-platform': { eye: [-70, 40, -26], target: [-22, 0, 0] },
      concourse: { eye: [-20, 11, -5], target: [-44.3, 8.5, 1] },
      platform: { eye: [-45, 1.8, 3.5], target: [-39.4, 1.48, 1.7] },
      paid: { eye: [-50.5, 9.8, 9.0], target: [-44.3, 8.5, 3] },
      'ent-a': { eye: [-132.8, 9.6, -21], target: [-143.3, 10.8, -21.5] },
      'ent-b': { eye: [31.4, 9.9, -18.3], target: [31.2, 10.55, -25.15] },
      'ent-c': { eye: [-122.8, 9.8, 1.1], target: [-132.5, 10.7, 1.1] },
      'ent-d': { eye: [-57.2, 10, 20.2], target: [-64.22, 9.79, 20.59] },
      'ent-e': { eye: [-32.7, 9.6, 21.6], target: [-25.85, 10.1, 21.75] },
      'ent-f': { eye: [40.8, 9.7, 20.35], target: [46.4, 10.65, 20.35] },
      scissors: { eye: [-150, 3.2, -1], target: [-128, -1, 0] },
      incident: { eye: [-21, 2.4, -4.4], target: [-7, 3, -1.4] },
      benches: { eye: [7.2, 1.7, 3.9], target: [14, 0.5, 0.6] },
      lift: { eye: [13.5, 1.65, 3.6], target: [18.0, 0.8, 0.6] },
      'street-a': { eye: [-186.5, 20.2, -20.8], target: [-166, 18.7, -22.4] },
      'street-b': { eye: [15.6, 20.4, -6.2], target: [30, 18.8, -21.5] },
      roundabout: { eye: [-462, 43, 16.5], target: [-378, 18, -2] },
      'train-1': { eye: [18.5, 1.6, -7.1], target: [13, 1.467, -6.8] },
      'train-2': { eye: [18.5, 1.6, 7.1], target: [13, 1.467, 6.8] },
      'arrival-1': { eye: [70, 1.9, -5.8], target: [40, 1.6, -3.6] },
      'arrival-2': { eye: [70, 1.9, 5.8], target: [40, 1.6, 3.6] },
    });
    expect(FLY_IN_START).toEqual({ eye: [-300, 80, 0], target: [-56.8, 18, 0] });
    expect(SAFE_Y).toBe(22);
  });

  it('starts the fly-in above and behind the south end of the box and descends to the overview', () => {
    const [x, y, z] = FLY_IN_START.eye;
    expect(x).toBeLessThan(overview.eye[0]);
    expect(z).toBe(0);
    expect(y).toBeGreaterThan(overview.eye[1]);
    const ys = sample(FLY_IN_START, overview).map((p) => p.eye[1]);
    for (let i = 1; i < ys.length; i++) expect(ys[i]).toBeLessThanOrEqual(ys[i - 1]!);
  });

  it('uses the DESIGN durations', () => {
    expect([FLY_IN_MS, PRESET_MS]).toEqual([2400, 1200]);
  });
});

describe('easeInOutCubic', () => {
  it('is monotone from 0 to 1, slow at both ends', () => {
    expect([easeInOutCubic(0), easeInOutCubic(0.5), easeInOutCubic(1)]).toEqual([0, 0.5, 1]);
    expect(easeInOutCubic(0.25)).toBeCloseTo(0.0625);
    for (let i = 1; i <= 100; i++) {
      expect(easeInOutCubic(i / 100)).toBeGreaterThanOrEqual(easeInOutCubic((i - 1) / 100));
    }
  });
});

describe('streetAt', () => {
  const a = PRESETS['street-a'];
  it.each([
    ['entrance A street view', a, true],
    ['the same on an upright phone', presetPose('street-a', true), true],
    ['the start of the walk up to it', approach(a), true],
    ['its start on an upright phone', approach(presetPose('street-a', true)), true],
    ['entrance B street view', PRESETS['street-b'], true],
    ['entrance C, in the middle of the road', { eye: [-165.2, 19.4, 0], target: [-154, 18.6, 0.5] }, true],
    ['the same on an upright phone', presetPose('street-b', true), true],
    ['overview', overview, false],
    ['fly-in start', FLY_IN_START, false],
    ['entrance A from above', { eye: [-172.8, 31, -19], target: a.target }, false],
    ['the pavement with the view on something far away', { eye: a.eye, target: overview.target }, false],
    ['an eye in the ground', { eye: [-187, 18, -19.4], target: a.target }, false],
    ['above the box mid-way', { eye: [-100, 20, 0], target: [-90, 19, 0] }, false],
    ['entrance A passage below the street', PRESETS['ent-a'], false],
  ] as [string, CameraPose, boolean][])('%s', (_, pose, street) => {
    expect(streetAt(pose) !== null).toBe(street);
  });

  it('tells the entrances apart', () => {
    expect(streetAt(a)).not.toBe(streetAt(PRESETS['street-b']));
  });
});

describe('roomOf', () => {
  it.each([
    ['concourse preset', concourse.eye, true],
    ['platform preset', platform.eye, true],
    ['overview', overview.eye, false],
    ['fly-in start', FLY_IN_START.eye, false],
    ['entrance A passage', [-153.8, 9.6, -21], true],
    ['the corridor south of entrance A, which is gone', [-180, 9.6, -6], false],
    ['entrance C link, inside the box', [-119, 9.6, -1.5], true],
    ['entrance C stair, behind the wall of the corridor', [-134, 9.6, 0.5], true],
    ['paid view, in the B1 ceiling', [0, 14, 9], false],
    ['scissors view', [-150, 3.2, -1], true],
    ['trackside', [0, 1, -9], true],
    ['beyond the side wall', [0, 1, 11], false],
    ['inside the side wall', [0, 9, -9.85], false],
    ['beyond the north end wall', [144, 1, 0], false],
    ['beyond the south end wall', [-257, 1, 0], false],
    ['end of the platform level', [140, 1, 0], true],
    ['south end of the platform level', [-255, 1, 0], true],
    ['beyond the north end of the concourse', [70, 9, 0], false],
    ['back of house on the concourse level', [-100, 9, 5], false],
    ['in the slab', [0, 6, 0], false],
    ['in the roof', [0, 14, 0], false],
    ['under the trackbed', [0, -3, 8], false],
  ] as [string, Vec3, boolean][])('%s', (_, eye, inside) => {
    expect(roomOf(new Vector3(...eye)) !== null).toBe(inside);
  });
});

describe('shaftOf', () => {
  const middle = ({ x, z }: Rect, y: number) => new Vector3((x[0] + x[1]) / 2, y, (z[0] + z[1]) / 2);

  it('every opening of the street leads to the passage of its entrance, from its ceiling up to where a street view begins', () => {
    for (const y of [12.6, 18.6]) expect(WELLS.map((r) => shaftOf(middle(r, y)))).toEqual(['A', 'B', 'B', 'C', 'D', 'E', 'F']);
    for (const y of [12.4, 18.7]) expect(WELLS.map((r) => shaftOf(middle(r, y)))).toEqual(WELLS.map(() => null));
  });

  it('every opening of the concourse leads to the platform, through the whole slab', () => {
    expect(VOIDS).toHaveLength(6);
    for (const y of [5, 7.9]) expect(VOIDS.map((r) => shaftOf(middle(r, y)))).toEqual(VOIDS.map(() => 'platform'));
    for (const y of [4.9, 8]) expect(VOIDS.map((r) => shaftOf(middle(r, y)))).toEqual(VOIDS.map(() => null));
  });

  it('the ground and the slab beside them lead nowhere', () => {
    for (const eye of [[-153.8, 14.65, -20], [0, 6, 5]] as const) expect(shaftOf(new Vector3(...eye))).toBeNull();
  });
});

describe('flightPath', () => {
  it.each(pairs)('%s starts at from and ends at to, exactly', (_, from, to) => {
    const path = flightPath(from, to);
    expect(path(0)).toEqual(from);
    expect(path(1)).toEqual(to);
    expect(path(-0.1)).toEqual(from);
    expect(path(1.1)).toEqual(to);
  });

  it.each(pairs)('%s never puts the eye in a slab', (_, from, to) => {
    expect(inSlab(sample(from, to), [from.eye, to.eye])).toEqual([]);
  });

  it.each(pairs)('%s passes through no room but its own two', (_, from, to) => {
    const own = [roomOf(new Vector3(...from.eye)), roomOf(new Vector3(...to.eye))];
    const strays = sample(from, to)
      .map((p) => new Vector3(...p.eye))
      .filter((eye) => !own.includes(roomOf(eye)) && roomOf(eye) !== null);
    expect(strays.map((e) => `${roomOf(e)} at ${e.toArray().map((v) => v.toFixed(1))}`)).toEqual([]);
  });

  it.each(pairs)('%s never stands in a room at a slab height', (_, from, to) => {
    const bad = sample(from, to).filter(({ eye: [x, y, z] }) => {
      if (!roomOf(new Vector3(x, y, z))) return false;
      return (y > 4.95 && y < 8) || (y > 12.5 && y < 18);
    });
    expect(bad).toEqual([]);
  });

  it.each(pairs)('%s has no jumps', (_, from, to) => {
    const eyes = sample(from, to).map((p) => new Vector3(...p.eye));
    const steps = eyes.slice(1).map((e, i) => e.distanceTo(eyes[i]!));
    // Halfway the easing is three times as fast as on average.
    const average = steps.reduce((sum, step) => sum + step, 0) / steps.length;
    expect(Math.max(...steps)).toBeLessThan(average * 3.3 + 1e-6);
  });

  it.each([
    ['concourse to platform', concourse, platform],
    ['platform to concourse', platform, concourse],
  ] as const)('%s goes up to SAFE_Y, across, then down', (_, from, to) => {
    const eyes = sample(from, to).map((p) => p.eye);
    const top = eyes.flatMap((e, i) => (e[1] > SAFE_Y - 0.01 ? [i] : []));
    expect(Math.max(...eyes.map((e) => e[1]))).toBeCloseTo(SAFE_Y);
    const first = eyes[top[0]!]!;
    const last = eyes[top.at(-1)!]!;
    expect(Math.abs(last[0] - first[0])).toBeGreaterThan(10);
    for (let i = 1; i < eyes.length; i++) {
      const dy = eyes[i]![1] - eyes[i - 1]![1];
      if (i <= top[0]!) expect(dy).toBeGreaterThan(-1e-6);
      else if (i > top.at(-1)!) expect(dy).toBeLessThan(1e-6);
    }
  });

  it('clears trains and screen doors on the way out of the platform', () => {
    const over = sample(platform, concourse).filter(
      ({ eye: [, y, z] }) => Math.abs(z) > 4.7 && Math.abs(z) < 8.5 && y < 4.95,
    );
    expect(over.length).toBeGreaterThan(0);
    for (const p of over) expect(p.eye[1]).toBeGreaterThan(3);
  });

  it.each([
    ['fly-in', FLY_IN_START, overview],
    ['along the platform', { eye: [-40, 3, -2], target: [0, 1, 0] }, platform],
  ] as [string, CameraPose, CameraPose][])('%s is a single straight segment', (_, from, to) => {
    const a = new Vector3(...from.eye);
    const dir = new Vector3(...to.eye).sub(a).normalize();
    let travelled = 0;
    for (const p of sample(from, to)) {
      const offset = new Vector3(...p.eye).sub(a);
      const along = offset.dot(dir);
      expect(offset.addScaledVector(dir, -along).length()).toBeLessThan(1e-6);
      expect(along).toBeGreaterThanOrEqual(travelled - 1e-9);
      travelled = along;
    }
  });

  it('keeps every preset flight out of the slabs from any orbited eye', () => {
    const bad: string[] = [];
    for (const x of [-155, -120, -14, 12, 70]) {
      for (const y of [1, 4.8, 6.2, 9, 12.3, 13, 17, 25]) {
        for (const z of [-25, -16, -2.5, 0, 12, 25]) {
          for (const [id, to] of Object.entries(PRESETS)) {
            const eye: Vec3 = [x, y, z];
            const path = flightPath({ eye, target: [0, 2, 0] }, to);
            const poses = Array.from({ length: 301 }, (_, i) => path(i / 300));
            if (inSlab(poses, [eye, to.eye]).length > 0) bad.push(`${x},${y},${z} to ${id}`);
          }
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it('gets out of a slab when the user left the camera in one', () => {
    const path = flightPath({ eye: [0, 5.2, 0], target: [10, 2, 0] }, platform);
    expect(path(1)).toEqual(platform);
    expect(inSlab([path(0.5), path(0.9)])).toEqual([]);
    const up = sample({ eye: [0, 5.2, 0], target: [10, 2, 0] }, platform).map((p) => p.eye[1]);
    expect(Math.max(...up)).toBeCloseTo(SAFE_Y);
  });
});
