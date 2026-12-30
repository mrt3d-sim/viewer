import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { grow, inRect, type Rect } from '../scene/layout';
import { forecourtFlats, forecourtSolids, forecourtTrees, heightAt, LANTERNS } from './forecourts';
import { KERB_M } from './furniture';
import { LANDMARK_PARTS, plainParts } from './landmarks';
import { Solid } from './solid';
import street from './street.json';
import { SURFACE } from './surfaces';
import { GATES, PAVEMENT_Y, WALKS, type Flat } from './thamrin';

const { low, high } = forecourtFlats();
/** All of them are rectangles. */
const rectOf = ({ rings: [ring] }: Flat): Rect => {
  const [xs, zs] = [ring!.map(({ x }) => x), ring!.map(({ y }) => -y)];
  return { x: [Math.min(...xs), Math.max(...xs)], z: [Math.min(...zs), Math.max(...zs)] };
};
const of = (surface: number): Rect[] => low.filter((flat) => flat.surface === surface).map(rectOf);
const paint = of(SURFACE.paint);
const atWalk = ({ z }: Rect): boolean => z.some((at) => at === WALKS[0] || at === WALKS[1]);
const [ramps, lanes] = [of(SURFACE.asphalt).filter(atWalk), of(SURFACE.asphalt).filter((at) => !atWalk(at))];

const pairs = (flat: readonly number[], size: number): [number, number][] => Array.from({ length: flat.length / size }, (_, i) => [flat[i * size]! / 10, flat[i * size + 1]! / 10]);
const posts = [...pairs(street.trees, 2), ...pairs(street.palms, 2), ...pairs(street.lanterns, 2), ...pairs(street.lamps, 3), ...LANTERNS, ...forecourtTrees(false)];
const houses = [...LANDMARK_PARTS.filter(({ from }) => from === 0), ...plainParts(street)].map(({ outline }) => outline);
const inHouse = (x: number, z: number): boolean =>
  houses.some((ring) =>
    ring.reduce((odd, a, i) => {
      const b = ring[(i + 1) % ring.length]!;
      return a.y > -z !== b.y > -z && x < ((b.x - a.x) * (-z - a.y)) / (b.y - a.y) + a.x ? !odd : odd;
    }, false),
  );

describe('the forecourts', () => {
  it.each(GATES)('no post and no tree stands on the driveway at $x, and a lane goes on behind it', ({ side, x, half }) => {
    const edge = WALKS[side < 0 ? 0 : 1];
    expect(posts.filter((at) => Math.abs(at[0] - x) < half + 0.4 && at[1] * side > 0 && Math.abs(at[1]) < Math.abs(edge) + 4)).toEqual([]);
    for (const at of [x - half + 0.1, x, x + half - 0.1]) expect(lanes.some((lane) => inRect(lane, at, edge + side * 3.2)), `${at}`).toBe(true);
  });

  it('no lane goes through a house, and nothing stands on one or in a bay', () => {
    const wrong: string[] = [];
    for (const { x: [x0, x1], z: [z0, z1] } of lanes) {
      for (let x = x0 + 0.1; x < x1; x += 0.9) for (let z = z0 + 0.1; z < z1; z += 0.9) if (inHouse(x, z)) wrong.push(`house ${x.toFixed(1)} ${z.toFixed(1)}`);
    }
    // Lawns and beds lie on some of the yards: who stands there stands on them.
    for (const [x, z] of posts) if (lanes.some((lane) => inRect(grow(lane, 0.2), x, z)) && heightAt(x, z) === 0) wrong.push(`post ${x.toFixed(1)} ${z.toFixed(1)}`);
    expect(wrong).toEqual([]);
    expect(paint.length, 'the lines of the bays').toBeGreaterThan(100);
    for (const { x, z } of paint) expect(lanes.some((lane) => inRect(lane, x[0], z[0]) && inRect(lane, x[1], z[1])), `${x} ${z}`).toBe(true);
  });

  it('one stands on what one sees', () => {
    // The last one painted is the one to be seen.
    const flats = [...low, ...high].map((flat) => ({ flat, at: rectOf(flat) })).reverse();
    const wrong: string[] = [];
    for (let x = -293; x < 100; x += 1.7) {
      for (let z = -200; z < 130; z += 1.3) {
        if (z > WALKS[0] - 0.3 && z < WALKS[1] + 0.3) continue;
        const here = heightAt(x, z);
        // Kerb stones are no flat shape.
        if (Math.abs(heightAt(x, z + 0.02) - here) < 0.01 && [[KERB_M, 0], [-KERB_M, 0], [0, KERB_M], [0, -KERB_M]].some(([dx, dz]) => Math.abs(heightAt(x + dx!, z + dz!) - here) > 0.05)) continue;
        const { flat } = flats.find(({ at }) => inRect(at, x, z)) ?? {};
        const seen = flat ? flat.y(x, z) : 0;
        if (Math.abs(seen - here) > 0.005) wrong.push(`${x.toFixed(1)} ${z.toFixed(1)}: ${seen}, not ${here}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('what lies higher has a side towards what lies lower: flat shapes write no depth, and one would look under it', async () => {
    const solid = new Solid();
    await forecourtSolids(solid, new Solid(), false, async () => {});
    const mesh = new Mesh(solid.geometry(), new MeshBasicMaterial({ side: DoubleSide }));
    const raised = [...high.map(rectOf), ...ramps, ...low.filter((flat) => flat.surface !== SURFACE.asphalt && flat.y(0, 0) > 0).map((flat) => grow(rectOf(flat), KERB_M))];
    const ray = new Raycaster();
    ray.far = 0.9;
    const open: string[] = [];
    let steps = 0;
    const look = (x: number, z: number, dx: number, dz: number): void => {
      const [outside, inside] = [heightAt(x + 0.35 * dx, z + 0.35 * dz), heightAt(x - 0.3 * dx, z - 0.3 * dz)];
      if (outside > inside - 0.05) return;
      steps++;
      // A second one beside it: the first may go through the joint between two stones.
      const closed = [0, 0.21].some((aside) => {
        ray.set(new Vector3(x + 0.35 * dx + aside * dz, (outside + inside) / 2, z + 0.35 * dz + aside * dx), new Vector3(-dx, 0, -dz));
        return ray.intersectObject(mesh).length > 0;
      });
      if (!closed) open.push(`${x.toFixed(1)} ${z.toFixed(1)}`);
    };
    for (const { x: [x0, x1], z: [z0, z1] } of raised) {
      for (let x = x0 + 0.4; x < x1; x += 2.3) for (const [z, dz] of [[z0, -1], [z1, 1]] as const) look(x, z, 0, dz);
      for (let z = z0 + 0.4; z < z1; z += 2.3) for (const [x, dx] of [[x0, -1], [x1, 1]] as const) look(x, z, dx, 0);
    }
    expect(ramps).toHaveLength(GATES.length);
    expect(steps).toBeGreaterThan(1000);
    expect(open).toEqual([]);
  });

  it('no lamp stands beside what lies higher: its light would lie under that', () => {
    const beside = Array.from({ length: 24 }, (_, i) => [2.5 * Math.cos((i * Math.PI) / 12), 2.5 * Math.sin((i * Math.PI) / 12)] as const);
    expect(LANTERNS.filter(([x, z]) => beside.some(([dx, dz]) => heightAt(x + dx, z + dz) > heightAt(x, z) + 0.05))).toEqual([]);
  });

  it('a phone has about half of the trees, among them all that stand in paving, where one sees their soil', () => {
    const [all, some] = [forecourtTrees(false), forecourtTrees(true)];
    const has = ([x, z]: readonly [number, number]): boolean => some.some((at) => at[0] === x && at[1] === z);
    expect(some.length / all.length).toBeLessThan(0.6);
    expect(some.filter(([x, z]) => !all.some((at) => at[0] === x && at[1] === z))).toEqual([]);
    expect(all.filter((at) => heightAt(...at) === PAVEMENT_Y && !has(at))).toEqual([]);
  });
});
