import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { roomOf, shaftOf, standingAt } from '../camera/flight';
import { presetPose, PRESETS, type PresetId } from '../camera/presets';
import { inRect } from '../scene/layout';
import { cinemaPose, SHOT_S } from './shot';
import { trip, type Place, type Trip } from './trip';
import { directionOf } from './way';

const OUTSIDE: PresetId[] = ['street-a', 'street-b', 'floor-street', 'roundabout'];
const views = (Object.keys(PRESETS) as PresetId[]).flatMap((id) => [false, true].map((upright) => [id, upright] as const));
const from = (id: PresetId, upright: boolean): Place => {
  const { eye, target } = presetPose(id, upright);
  return { eye, ...directionOf(eye, target), fov: 35, outside: OUTSIDE.includes(id) };
};
const go = (id: PresetId, upright: boolean, linked = false): Trip => trip(from(id, upright), from(id, upright), upright, linked);
const every = (from: number, to: number, step: number): number[] => Array.from({ length: Math.ceil((to - from) / step) }, (_, i) => from + i * step);

describe('the trip: way in, shot, way back', () => {
  it.each(views)('from "%s" (upright %s): begins and ends there, and is over the streets without a break in between', (id, upright) => {
    const start = from(id, upright);
    const { seconds, at } = go(id, upright);
    for (const t of [0, seconds]) {
      const { eye, target, fov, own } = at(t);
      const { yaw, pitch } = directionOf(eye, target);
      expect([...eye, Math.cos((yaw * Math.PI) / 180), pitch, fov, own], `${t}`).toEqual([...start.eye, Math.cos((start.yaw * Math.PI) / 180), start.pitch, 35, 1].map((v) => expect.closeTo(v, 5)));
    }
    const shown = every(0, seconds, 0.05).map((t) => at(t).streets);
    const changes = shown.slice(1).filter((on, i) => on !== shown[i]).length;
    expect(changes, 'melts').toBe(OUTSIDE.includes(id) ? 0 : 2);
    expect(shown[Math.floor(shown.length / 2)]).toBe(true);
    expect(every(0, seconds, 0.05).filter((t) => at(t).own === 0).length * 0.05, 'the shot').toBeCloseTo(SHOT_S, 0);
  });

  it.each(views.filter(([id]) => !OUTSIDE.includes(id)))('from "%s" (upright %s): in the station it stays in its room and clear of what stands there', (id, upright) => {
    const start = new Vector3(...presetPose(id, upright).eye);
    const room = roomOf(start) ?? shaftOf(start);
    const { seconds, at } = go(id, upright);
    for (const t of every(0, seconds, 0.05).filter((t) => !at(t).streets)) {
      const [x, y, z] = at(t).eye;
      const eye = new Vector3(x, y, z);
      if (!room) continue;
      expect(roomOf(eye) ?? shaftOf(eye), `${t}`).toBe(room);
      expect(eye.distanceTo(start)).toBeLessThan(1.51);
      expect(standingAt(y).some((r) => inRect(r, x, z)) && !standingAt(start.y).some((r) => inRect(r, start.x, start.z)), `${t}`).toBe(false);
    }
  });

  it('melts under a roof too, though the streets are in the picture', () => {
    const under: Place = { eye: [-160, 18.6, 0], yaw: 0, pitch: 0, fov: 35, outside: true };
    const { at } = trip(under, under, false, false);
    expect([at(0).streets, at(2).streets]).toEqual([false, true]);
    expect(at(0.75).eye, 'not up through that roof').toEqual(under.eye.map((v) => expect.closeTo(v)));
  });

  it('by its link begins with the shot itself', () => {
    const { at, seconds } = go('street-a', false, true);
    expect(at(0)).toEqual({ ...cinemaPose(0, false), streets: true, own: 0 });
    expect(seconds).toBeLessThan(SHOT_S + 7.01);
  });
});
