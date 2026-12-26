import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { presetPose, PRESETS, type PresetId } from '../camera/presets';
import { GROUND_Y } from '../scene/Ground';
import type { Vec3 } from '../scene/layout';
import { STATION_BOXES } from '../world/busStation';
import { isFree } from '../world/labelPlaces';
import { cinemaPose, SHOT_S } from './shot';
import { above, directionOf, turned, way, type Stand } from './way';

const DT = 1 / 60;
const stand = ({ eye, target }: { eye: Vec3; target: Vec3 }): Stand => ({ eye, ...directionOf(eye, target), fov: 35 });
/** The views from which the way begins without a cut. */
const OUTSIDE: PresetId[] = ['street-a', 'street-b', 'floor-street', 'roundabout'];
const direct = OUTSIDE.flatMap((id) => [false, true].map((upright): [string, Stand, boolean] => [`${id}${upright ? ', upright' : ''}`, stand(presetPose(id, upright)), upright]));
/** Every view of the station from the place over it. */
const melted = (Object.keys(PRESETS) as PresetId[])
  .filter((id) => !OUTSIDE.includes(id))
  .flatMap((id) => [false, true].map((upright): [string, Stand, boolean] => [`${id}${upright ? ', upright' : ''}`, { ...stand(presetPose(id, upright)), eye: above(presetPose(id, upright).eye) }, upright]));
const ways = [...direct, ...melted].flatMap(([name, from, upright]) => [0, SHOT_S].map((second) => [`${name}, ${second ? 'back' : 'in'}`, from, second, upright] as const));
const every = (seconds: number, step: number): number[] => Array.from({ length: Math.ceil(seconds / step) + 1 }, (_, i) => Math.min(seconds, i * step));

describe('the way into the shot and back', () => {
  it.each(ways)('from %s: begins where the camera is, and is there with the place, the speed, the turn and the lens of the shot', (_, from, second, upright) => {
    const { seconds, at } = way(from, second, upright);
    expect(seconds).toBeGreaterThanOrEqual(5);
    expect(seconds).toBeLessThanOrEqual(7);
    const first = at(0);
    expect(first.eye).toEqual(from.eye.map((v) => expect.closeTo(v, 6)));
    const { yaw, pitch } = directionOf(first.eye, first.target);
    expect([turned(yaw - from.yaw), pitch, first.fov]).toEqual([0, from.pitch, 35].map((v) => expect.closeTo(v, 6)));
    const [end, shot] = [at(seconds), cinemaPose(second, upright)];
    expect([...end.eye, end.fov]).toEqual([...shot.eye, shot.fov].map((v) => expect.closeTo(v, 6)));
    const speed = (a: { eye: Vec3 }, b: { eye: Vec3 }): number[] => a.eye.map((v, i) => (v - b.eye[i]!) / 1e-3);
    const looks = ({ eye, target }: { eye: Vec3; target: Vec3 }): Vector3 => new Vector3(...target).sub(new Vector3(...eye)).normalize();
    expect(looks(end).angleTo(looks(shot))).toBeLessThan(1e-5);
    const [before, after] = [at(seconds - 1e-3), cinemaPose(second + 1e-3, upright)];
    expect(speed(end, before)).toEqual(speed(after, shot).map((v) => expect.closeTo(v, 1)));
    expect((looks(end).angleTo(looks(before)) - looks(after).angleTo(looks(shot))) / 1e-3, 'turn, radians a second').toBeCloseTo(0, 2);
  });

  it.each(ways)('from %s: is one move, and goes through no building, bus station or entrance', (_, from, second, upright) => {
    const { seconds, at } = way(from, second, upright);
    const poses = every(seconds, DT).map(at);
    expect(isFree(poses.map((p) => p.eye))).toBe(true);
    const eyes = poses.map((p) => new Vector3(...p.eye));
    const pulls = eyes.slice(2, -1).map((eye, i) => eye.clone().add(eyes[i]!).addScaledVector(eyes[i + 1]!, -2).length() / DT ** 2);
    expect(Math.max(...pulls), 'metres a second, each second').toBeLessThan(75);
    // No kink: the pull itself changes little by little.
    expect(Math.max(...pulls.slice(1).map((v, i) => Math.abs(v - pulls[i]!)))).toBeLessThan(6);
    const views = poses.map((p) => new Vector3(...p.target).sub(new Vector3(...p.eye)));
    expect(Math.max(...views.slice(1).map((v, i) => v.angleTo(views[i]!) / DT)), 'radians a second').toBeLessThan(1.8);
  });

  /** From the station it goes south, and on the way back it looks north: these views look the other way. */
  const behind = ways.filter(([, from, second]) => from.eye[0] > -300 && Math.abs(turned(from.yaw - (second ? 0 : 180))) > 160);
  it.each(behind)('from %s: turns over the road, not past the wall behind it, and looks down there', (_, from, second, upright) => {
    const { seconds, at } = way(from, second, upright);
    const looks = every(seconds * 0.6, 0.1).map((t) => at(t)).map(({ eye, target }) => directionOf(eye, target));
    const road = looks.map(({ yaw }) => Math.sin((yaw * Math.PI) / 180) * (from.eye[2] > 13 ? -1 : 1));
    expect(Math.max(...road)).toBeGreaterThan(0.9);
    expect(Math.min(...road)).toBeGreaterThan(-0.3);
    expect(Math.min(...looks.map(({ pitch }) => pitch))).toBeLessThan(-20);
  });

  it.each(ways)('from %s: high over the bus station and beside it', (_, from, second, upright) => {
    const { seconds, at } = way(from, second, upright);
    for (const t of every(seconds, 0.05)) {
      const [x, y, z] = at(t).eye;
      for (const { x: [x0, x1], z: [z0, z1], top } of STATION_BOXES) {
        if (x > x0 - 5 && x < x1 + 5 && z > z0 - 5 && z < z1 + 5) expect(y - GROUND_Y - top, `${t}`).toBeGreaterThan(5);
      }
    }
  });
});
