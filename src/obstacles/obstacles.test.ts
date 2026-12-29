import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../crowd/mulberry32';
import { CONCOURSE_Y, FACILITY_LAYOUT, facilityRect, PLATFORM_Y, STREET_Y } from '../scene/layout';
import type { P3 } from '../world/solid';
import street from '../world/street.json';
import { createStreetObjects } from '../world/streetObjects';
import { CLIMB_M, Obstacles, PERSON, rectangle, type Height, type Obstacle } from './obstacles';
import { stationObstacles } from './stationObstacles';
import { streetObstacles } from './streetObstacles';

const box = (name: string, x: [number, number], z: [number, number], low: Height, high: Height): Obstacle => ({ name, at: rectangle({ x, z }), low, high });
const floor = box('floor', [-20, 20], [-20, 20], -0.3, 0);

describe('what is solid', () => {
  const wall = box('wall', [2, 2.2], [-5, 5], 0, 3);
  const beam = box('beam', [-6, -5], [-5, 5], 1.7, 2);
  const post: Obstacle = { name: 'post', at: [[0, 5]], r: 0.1, low: 0, high: 1 };
  const all = new Obstacles([floor, wall, beam, post]);

  it('has room beside something, not in it, nor where the head knocks against it', () => {
    expect(all.inTheWay(1.7, 0, 0)).toBeNull();
    expect(all.inTheWay(1.8, 0, 0)?.name).toBe('wall');
    expect(all.inTheWay(2.1, 0, 0)?.name).toBe('wall');
    expect(all.inTheWay(-5.5, 0, 0)?.name).toBe('beam');
    expect(all.inTheWay(-5.5, 0, 0, { r: 0.25, tall: 1.6 })).toBeNull();
    expect(all.inTheWay(0, 0, 4.7)?.name).toBe('post');
    expect(all.inTheWay(0, 0, 4.6)).toBeNull();
    // On its top there is room again.
    expect(all.inTheWay(0, 1, 5)).toBeNull();
  });

  it('tells how far something round gets on a straight way', () => {
    expect(all.reach([0, 1.5, 0], [1, 1.5, 0], 0.2)).toBe(1);
    expect(all.reach([0, 1.5, 0], [4, 1.5, 0], 0.2) * 4).toBeCloseTo(1.8, 1);
    // From within something nowhere, however little of it, and a line of sight has an end.
    for (const x of [2.1, 2.39]) expect(all.reach([x, 1.5, 0], [4, 1.5, 0], 0.2)).toBe(0);
    expect(all.reach([0, 1.5, 0], [4, 1.5, 0], 0) * 4).toBeCloseTo(1.95, 1);
    // Over the post, and not through the floor.
    expect(all.reach([0, 1.5, 4], [0, 1.5, 6], 0.2)).toBe(1);
    expect(all.reach([0, 1.5, 0], [0, -1.5, 0], 0.2) * 3).toBeCloseTo(1.3, 1);
  });

  it('lets one slide along a wall and round its end, and stops one who goes straight at it', () => {
    const [x, , z] = all.walk([1.5, 0, 0], 3, 3);
    expect(x).toBeLessThanOrEqual(2 - PERSON.r + 1e-3);
    expect(z).toBeCloseTo(3, 1);
    // However far one step goes, nobody is on the other side of a thin wall.
    expect(all.walk([1, 0, 0], 50, 0)[0]).toBeCloseTo(2 - PERSON.r, 2);
    let at: P3 = [1.5, 0, 4];
    for (let i = 0; i < 200; i++) at = all.walk(at, 0.03, 0.03);
    expect(at[0], 'past the end of the wall').toBeGreaterThan(2.5);
  });

  it('steps up a kerb and down again, not up a wall nor over an edge', () => {
    const world = new Obstacles([floor, box('kerb', [1, 2], [-5, 5], 0, CLIMB_M), box('table', [-2, -1], [-5, 5], 0, 0.3), box('pit', [5, 9], [-5, 5], -4, -3)]);
    expect(world.walk([0, 0, 0], 1.5, 0)).toEqual([1.5, CLIMB_M, 0]);
    expect(world.walk([1.5, CLIMB_M, 0], 1.5, 0)[1]).toBe(0);
    expect(world.walk([0, 0, 0], -3, 0)[0]).toBeCloseTo(-1 + PERSON.r, 2);
    const roof = new Obstacles([box('roof', [-1, 1], [-1, 1], 0, 5)]);
    expect(roof.ground(2, 0, 5)).toBe(-Infinity);
    expect(roof.walk([0, 5, 0], 9, 0)[0], 'the feet stay on it').toBeLessThanOrEqual(1.01);
    expect(roof.walk([0.9, 5, 0], 3, 0.5)[2], 'and go along its edge').toBeCloseTo(0.5, 2);
    const stage = new Obstacles([box('stage', [-5, 0], [-5, 5], 0, 0.3), floor]);
    expect(stage.walk([-1, 0.3, 0], 3, 0)[0], 'a step down of 0.3 m is an edge').toBeLessThanOrEqual(0.01);
  });

  it('knows what stands open, and what is there only now', () => {
    const world = new Obstacles([floor, box('door 1', [1, 1.2], [-1, 1], 0, 2), box('door 2', [3, 3.2], [-1, 1], 0, 2)]);
    world.open.add('door 1');
    expect(world.walk([0, 0, 0], 5, 0)[0]).toBeCloseTo(3 - PERSON.r, 2);
    world.open.delete('door 1');
    expect(world.walk([0, 0, 0], 5, 0)[0]).toBeCloseTo(1 - PERSON.r, 2);
    world.passing = [{ name: 'somebody', at: [[-2, 0]], r: 0.25, low: 0, high: 1.7 }];
    expect(world.walk([0, 0, 0], -5, 0)[0]).toBeCloseTo(-1.5, 2);
    world.passing = [];
    expect(world.walk([0, 0, 0], -5, 0)[0]).toBe(-5);
  });

  it('nobody is in his own way, only in that of others', () => {
    const [self, other] = [0, 0.6].map((x): Obstacle => ({ name: 'somebody', at: [[x, 0]], r: 0.25, low: 0, high: 1.7 })) as [Obstacle, Obstacle];
    const world = new Obstacles([floor]);
    world.passing = [self, other];
    const who = { ...PERSON, self };
    expect(world.inTheWay(0, 0, 0)).toBe(self);
    expect(world.inTheWay(0, 0, 0, who)).toBeNull();
    expect(world.walk([0, 0, 0], -0.02, 0, who)).toEqual([-0.02, 0, 0]);
    expect(world.walk([0, 0, 0], 1, 0, who)[0]).toBeCloseTo(0.1, 2);
    expect(world.reach([0, 1, 0], [-1, 1, 0], 0.2, self)).toBe(1);
  });
});

const now = async (): Promise<void> => {};

describe('somebody who walks through the station and the street', async () => {
  const all = new Obstacles([...stationObstacles(), ...(await streetObstacles(street, (await createStreetObjects(street, false, now)).group, now))]);
  /** Goes straight from place to place, in steps as in a picture. */
  const go = (from: P3, ...to: [x: number, z: number][]): P3 =>
    to.reduce((at, [x, z]) => {
      for (let i = 0; i < 4000 && Math.hypot(x - at[0], z - at[2]) > 0.03; i++) {
        const far = Math.hypot(x - at[0], z - at[2]);
        const step = Math.min(far, 0.05) / far;
        at = all.walk(at, (x - at[0]) * step, (z - at[2]) * step);
      }
      return at;
    }, from);

  it.each([
    ['from the platform to the hall', 'STR-P1', [-36.6, 1.1], [-17, 1.1], PLATFORM_Y, CONCOURSE_Y],
    ['up the running stair to it', 'ESC-P1', [-36.6, -1], [-17, -1], PLATFORM_Y, CONCOURSE_Y],
    ['from the hall to the street', 'STR-C1', [-141.5, -21.4], [-165.6, -21.4], CONCOURSE_Y, STREET_Y],
  ] as const)('comes %s and back: %s', (_, id, foot, head, low, high) => {
    const up = go([foot[0], low, foot[1]], [...head]);
    expect(up[0]).toBeCloseTo(head[0], 1);
    expect(up[1]).toBeCloseTo(high, 1);
    const down = go(up, [...foot]);
    expect(down[0]).toBeCloseTo(foot[0], 1);
    expect(down[1]).toBeCloseTo(low, 1);
    if (FACILITY_LAYOUT[id].kind !== 'stair') return;
    // Its steps are level, each a sixth of a metre over the last one.
    const { x, z } = facilityRect(id);
    const treads = Array.from({ length: 160 }, (_, i) => (all.ground(x[0] + 0.05 + i * 0.1, (z[0] + z[1]) / 2 + 0.3, high) - low) * 6);
    expect(treads.filter((n) => Math.abs(n - Math.round(n)) > 1e-6)).toEqual([]);
  });

  it.each([['ESC-C3', [-70.95, 21.45], [0.025, 0]], ['ESC-C2', [27.75, -32.55], [0, 0.025]]] as const)('is not thrown aside where %s comes down over his head', (_, [x, z], [dx, dz]) => {
    const [nx, , nz] = all.walk([x, CONCOURSE_Y, z], dx, dz);
    expect(Math.hypot(nx - x, nz - z)).toBeLessThan(0.03);
  });

  it('comes through a gate only while it stands open', () => {
    const { position: [line, y] } = FACILITY_LAYOUT['GATE-1'];
    const lane = Array.from({ length: 170 }, (_, i) => -7 + i * 0.1).find((z) => all.inTheWay(line, y, z, { r: 0.05, tall: 1.85 })?.name === 'GATE-1 3')! + 0.3;
    const start: P3 = [line - 2, y, lane];
    expect(go(start, [line + 2, lane])[0]).toBeLessThan(line);
    all.open.add('GATE-1 3');
    expect(go(start, [line + 2, lane])[0]).toBeCloseTo(line + 2, 1);
    all.open.clear();
  });

  it.each([['platform', [0, PLATFORM_Y, 3.5]], ['hall', [0, CONCOURSE_Y, 4]], ['street', [-175, STREET_Y, -22]]] as [string, P3][])('is never in anything, never falls and never gets stuck in an hour of going to and fro: %s', (_, start) => {
    const rand = mulberry32(8);
    let [at, way]: [P3, number] = [[start[0], all.ground(start[0], start[2], start[1]), start[2]], 0];
    const [seen, faults] = [new Set<string>(), [] as string[]];
    const eightWays = Array.from({ length: 8 }, (_, n) => [Math.cos((n * Math.PI) / 4) * 0.3, Math.sin((n * Math.PI) / 4) * 0.3] as const);
    for (let step = 0; step < 36_000 && !faults.length; step++) {
      // Every two seconds another way, at the pace of somebody in a hurry.
      if (step % 20 === 0) way = rand() * 2 * Math.PI;
      const [x, y, z] = at;
      at = all.walk(at, Math.cos(way) * 0.3, Math.sin(way) * 0.3);
      const inside = all.inTheWay(...at);
      if (inside) faults.push(`in: ${inside.name}`);
      if (Math.abs(at[1] - y) > 0.7 || Math.abs(all.ground(at[0], at[2], at[1]) - at[1]) > 1e-6) faults.push('fell');
      if (at[0] === x && at[2] === z && !eightWays.some(([dx, dz]) => { const [nx, , nz] = all.walk(at, dx, dz); return Math.hypot(nx - x, nz - z) > 0.1; })) faults.push('stuck');
      if (faults.length) faults.push(`step ${step}, from ${x} ${y} ${z} to ${at.join(' ')}`);
      seen.add(`${Math.round(at[0] / 5)} ${Math.round(at[2] / 5)}`);
    }
    expect(faults).toEqual([]);
    expect(seen.size, 'gets about').toBeGreaterThan(20);
  });
});
