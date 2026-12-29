import { describe, expect, it } from 'vitest';
import { PLATFORM_Y, TRACK_Z, type Track } from '../scene/layout';
import type { P3 } from '../world/solid';
import { Obstacles, PERSON } from './obstacles';
import { CAR, CAR_DOOR, trainObstacles } from './trainObstacles';

describe.each([1, 2] as Track[])('a train at the stop of track %i', (track) => {
  const middle = TRACK_Z[track];
  const out = -Math.sign(middle);
  const made = (): Obstacles => new Obstacles(trainObstacles(track));
  /** A metre over the floor, from the platform to the middle of a car, or to its far side. */
  const reach = (solid: Obstacles, x: number, to = 0): number => solid.reach([x, PLATFORM_Y + 1, middle + out * 2.2] satisfies P3, [x, PLATFORM_Y + 1, middle + out * to] satisfies P3, PERSON.r);
  const doors = [50, 30, 10, -10, -30, -50].flatMap((car) => CAR_DOOR.at.map((at) => car + at));
  const door = 10 + CAR_DOOR.at[1];

  it('lets nobody in while its doors are shut, and through each of the 24 once they are open', () => {
    const solid = made();
    for (const x of doors) expect(reach(solid, x), `door at ${x}`).toBeLessThan(0.35);
    solid.open.add(`TRAIN-${track}`);
    for (const x of doors) expect(reach(solid, x), `door at ${x}`).toBe(1);
    // Beside a door is its wall, and on the far side there is none that opens.
    expect(reach(solid, door + 1.4)).toBeLessThan(0.35);
    expect(reach(solid, door, -2.2)).toBeLessThan(0.8);
  });

  it('has a floor as high as the platform, a ceiling, room to stand and benches to walk round', () => {
    const solid = made();
    expect(solid.ground(door, middle, PLATFORM_Y)).toBe(PLATFORM_Y);
    expect(solid.inTheWay(door, PLATFORM_Y, middle), 'the middle of the car is free').toBeNull();
    expect(solid.inTheWay(door, PLATFORM_Y, middle, { r: PERSON.r, tall: CAR.ceiling + 0.05 })).not.toBeNull();
    expect(solid.inTheWay(door + 2.5, PLATFORM_Y, middle - out * 1.1)?.name).toBe('bench');
    // From end to end of the car, and not into the next one.
    const along = solid.reach([10, PLATFORM_Y + 1, middle], [30, PLATFORM_Y + 1, middle], PERSON.r) * 20;
    expect(along).toBeGreaterThan(CAR.end - 2 * PERSON.r);
    expect(along).toBeLessThan(CAR.end);
  });
});
