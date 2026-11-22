import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../scene/layout';
import { easeInOutCubic, flightPath, FLY_IN_MS, inStation, PRESET_MS } from './flight';
import { FLY_IN_START, PRESETS, SAFE_Y, type CameraPose } from './presets';

const { overview, concourse, platform } = PRESETS;
const SAMPLES = 1500;

function sample(from: CameraPose, to: CameraPose): CameraPose[] {
  const path = flightPath(from, to);
  return Array.from({ length: SAMPLES + 1 }, (_, i) => path(i / SAMPLES));
}

/** Eyes inside a slab of the box: B2 ceiling to B1 floor, and the concourse roof. */
function inSlab(poses: CameraPose[]): Vec3[] {
  return poses
    .map((p) => p.eye)
    .filter(([x, y, z]) => {
      if (Math.abs(x) >= 150 || Math.abs(z) >= 16.9) return false;
      return (y > 4.97 && y < 6) || (y > 10.5 && y < 11.5);
    });
}

const pairs: [string, CameraPose, CameraPose][] = [
  ['fly-in', FLY_IN_START, overview],
  ['overview to concourse', overview, concourse],
  ['overview to platform', overview, platform],
  ['concourse to overview', concourse, overview],
  ['concourse to platform', concourse, platform],
  ['platform to overview', platform, overview],
  ['platform to concourse', platform, concourse],
];

describe('presets', () => {
  it('holds the brief poses', () => {
    expect(PRESETS).toEqual({
      overview: { eye: [-105, 48, 42], target: [-18, 2, 0] },
      concourse: { eye: [-14, 9, 2], target: [-30, 6.3, -6.5] },
      platform: { eye: [-40.6, 1.7, 0], target: [-20, 0.5, 0] },
    });
    expect(FLY_IN_START).toEqual({ eye: [-150, 70, 0], target: [-60, 11.5, 0] });
    expect(SAFE_Y).toBe(14);
  });

  it('starts the fly-in above and behind the entrance stub and descends to the overview', () => {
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

describe('inStation', () => {
  it.each([
    ['concourse preset', concourse.eye, true],
    ['platform preset', platform.eye, true],
    ['overview', overview.eye, false],
    ['fly-in start', FLY_IN_START.eye, false],
    ['trackside', [0, 1, -10], true],
    ['beyond the side wall', [0, 1, 17], false],
    ['inside the side wall', [0, 8, -16.75], false],
    ['beyond the end wall', [151, 1, 0], false],
    ['beyond the end of the concourse', [105, 8, 0], false],
    ['end of the platform level', [140, 1, 0], true],
    ['in the slab', [0, 5.5, 0], false],
    ['in the roof', [0, 11, 0], false],
    ['under the trackbed', [0, -3, 8], false],
  ] as [string, Vec3, boolean][])('%s', (_, eye, inside) => {
    expect(inStation(new Vector3(...eye))).toBe(inside);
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
    expect(inSlab(sample(from, to))).toEqual([]);
  });

  it.each(pairs)('%s has no jumps', (_, from, to) => {
    const eyes = sample(from, to).map((p) => new Vector3(...p.eye));
    const steps = eyes.slice(1).map((e, i) => e.distanceTo(eyes[i]!));
    expect(Math.max(...steps)).toBeLessThan(1);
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
      ({ eye: [, y, z] }) => Math.abs(z) > 4.7 && Math.abs(z) < 8.5 && y < 4.97,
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
    for (const x of [-120, -14, 12, 70]) {
      for (const y of [1, 4.8, 6.2, 9, 10.3, 11.6, 13, 25]) {
        for (const z of [-25, -12, 0, 2.5, 16, 25]) {
          for (const [id, to] of Object.entries(PRESETS)) {
            const path = flightPath({ eye: [x, y, z], target: [0, 2, 0] }, to);
            const poses = Array.from({ length: 301 }, (_, i) => path(i / 300));
            if (inSlab(poses).length > 0) bad.push(`${x},${y},${z} to ${id}`);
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
  });
});
