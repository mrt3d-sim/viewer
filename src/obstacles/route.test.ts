import { describe, expect, it } from 'vitest';
import { crowdSlots } from '../crowd/crowdMath';
import { mulberry32 } from '../crowd/mulberry32';
import { CONCOURSE_Y, PLATFORM_Y } from '../scene/layout';
import type { P3 } from '../world/solid';
import { Obstacles, PERSON, rectangle, type Obstacle } from './obstacles';
import { Paths, type Round } from './route';
import { stationObstacles } from './stationObstacles';

const box = (name: string, x: [number, number], z: [number, number], low: number, high: number): Obstacle => ({ name, at: rectangle({ x, z }), low, high });
const floor = box('floor', [-10, 10], [-10, 10], -0.3, 0);
const AREA = { x: [-9, 9], z: [-9, 9] } as const;
const area = (): { x: [number, number]; z: [number, number] } => ({ x: [...AREA.x], z: [...AREA.z] });
const length = (way: readonly P3[]): number => way.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - way[i]![0], p[2] - way[i]![2]), 0);
/** Every place along a way, 5 cm apart. */
const along = (way: readonly P3[]): P3[] => way.slice(1).flatMap((b, i) => {
  const a = way[i]!;
  const n = Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / 0.05);
  return Array.from({ length: n + 1 }, (_, k): P3 => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n, a[2] + ((b[2] - a[2]) * k) / n]);
});

describe('a way on foot', () => {
  const wall = box('wall', [-0.1, 0.1], [-10, 6], 0, 3);

  it('goes straight where nothing is in the way', () => {
    expect(new Paths(new Obstacles([floor]), area(), 0).find([-5, 0, -3], [6, 0, 2])).toEqual([[-5, 0, -3], [6, 0, 2]]);
  });

  it('goes round the end of a wall, with some room beside it, and not where there is no way', () => {
    const solid = new Obstacles([floor, wall]);
    const way = new Paths(solid, area(), 0).find([-5, 0, 0], [5, 0, 0])!;
    expect(along(way).every(([x, y, z]) => solid.room(x, y, z, 1) > PERSON.r)).toBe(true);
    expect(Math.min(...along(way).map(([x, y, z]) => solid.room(x, y, z, 1)))).toBeGreaterThan(0.4);
    expect(length(way)).toBeLessThan(17.5);
    solid.add([box('wall', [-0.1, 0.1], [6, 10], 0, 3)]);
    expect(new Paths(solid, area(), 0).find([-5, 0, 0], [5, 0, 0])).toBeNull();
  });

  it('goes through a narrow door only when there is no other way near by', () => {
    const door = [box('wall', [-0.1, 0.1], [-10, -0.3], 0, 3), box('wall', [-0.1, 0.1], [0.3, 10], 0, 3)];
    expect(new Paths(new Obstacles([floor, ...door]), area(), 0).find([-3, 0, 1], [3, 0, 1])!.some(([x, , z]) => Math.abs(x) < 0.6 && Math.abs(z) < 0.06)).toBe(true);
    const wide = [box('wall', [-0.1, 0.1], [-10, -2.5], 0, 3), box('wall', [-0.1, 0.1], [-0.3, 0.3], 0, 3), box('wall', [-0.1, 0.1], [0.9, 10], 0, 3)];
    // From -2.5 to -0.3 there are two metres, from 0.3 to 0.9 only just enough.
    expect(along(new Paths(new Obstacles([floor, ...wide]), area(), 0).find([-3, 0, 0.4], [3, 0, 0.4])!).some(([x, , z]) => Math.abs(x) < 0.05 && z < -0.9)).toBe(true);
  });

  it('goes round people, and past them where they stand close to a wall', () => {
    const solid = new Obstacles([floor, box('wall', [-9, 9], [-1.2, -1], 0, 3), box('wall', [-9, 9], [1, 1.2], 0, 3)]);
    const [one, two]: Round[] = [{ x: 0, z: -0.4, r: 0.48 }, { x: 3, z: 0.4, r: 0.48 }] as Round[];
    const way = new Paths(solid, area(), 0).find([-5, 0, 0], [6, 0, 0], [one!, two!])!;
    for (const [x, , z] of along(way)) for (const p of [one!, two!]) expect(Math.hypot(x - p.x, z - p.z)).toBeGreaterThan(0.47);
    const both: Round[] = [{ x: 0, z: -0.3, r: 0.48 }, { x: 0, z: 0.4, r: 0.48 }];
    expect(new Paths(solid, area(), 0).find([-5, 0, 0], [6, 0, 0], both), 'between two who stand in the way').toBeNull();
    // Whoever already stands nearer than that may leave.
    expect(new Paths(solid, area(), 0).find([0, 0, 0], [6, 0, 0], [{ x: -0.3, z: 0, r: 0.48 }])).not.toBeNull();
  });
});

describe('ways through the station', () => {
  const solid = new Obstacles(stationObstacles());

  it('go from the foot of a stair to every place on a platform where somebody may wait, however many wait there', () => {
    const rand = mulberry32(3);
    for (const track of [1, 2] as const) {
      const slots = crowdSlots(track);
      const paths = new Paths(solid, { x: [-61, 61], z: [-4.485, 4.485] }, PLATFORM_Y);
      const places = Array.from({ length: 84 }, (_, i): Round => ({ x: slots[2 * i]!, z: slots[2 * i + 1]!, r: 0.48 }));
      for (let n = 0; n < 40; n++) {
        const i = Math.floor(rand() * places.length);
        const others = places.filter((_, k) => k !== i);
        const way = paths.find([-36.6, PLATFORM_Y, 1], [places[i]!.x, PLATFORM_Y, places[i]!.z], others);
        expect(way, `place ${i}`).not.toBeNull();
        const near: string[] = [];
        for (const [x, y, z] of along(way!)) {
          if (y !== PLATFORM_Y || solid.inTheWay(x, y, z)) near.push(`${solid.inTheWay(x, y, z)?.name} at ${x} ${y} ${z}`);
          for (const p of others) if (Math.hypot(x - p.x, z - p.z) < 0.45) near.push(`somebody at ${x} ${z}`);
        }
        expect(near, `on the way to place ${i} of track ${track}`).toEqual([]);
      }
    }
  });

  it('stay on their floor, wherever somebody has looked for one before', () => {
    const paths = new Paths(solid, { x: [-40, 32], z: [-4.485, 4.485] }, PLATFORM_Y);
    const [foot, beside]: P3[] = [[-36.6, PLATFORM_Y, 1], [-27, PLATFORM_Y, 3.6]];
    const way = paths.find(foot!, beside!);
    expect(way).not.toBeNull();
    // Nobody gets there: the whole platform is searched for a way.
    expect(paths.find(foot!, [-27, CONCOURSE_Y, 0])).toBeNull();
    expect(paths.find(foot!, beside!)).toEqual(way);
  });
});
