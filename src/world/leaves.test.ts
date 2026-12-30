import { Matrix4, MeshBasicMaterial, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CLIMB_M, Obstacles } from '../obstacles/obstacles';
import { forecourtTrees, heightAt } from './forecourts';
import { solidHouses } from './landmarks';
import { CLOSED, fallingLeaves } from './leaves';
import street from './street.json';
import { GUSTS_S } from './wind';

const houses = new Obstacles(solidHouses(street));
const TREES = [...Array.from({ length: street.trees.length / 2 }, (_, i) => [street.trees[i * 2]! / 10, street.trees[i * 2 + 1]! / 10] as const), ...forecourtTrees(false)];
const PLACES = [['on a forecourt', [-205, 2, 36]], ['the start view', [-192, 2.5, -22]], ['under a tree', [-90, 2.5, -18.5]], ['at the roundabout', [-345, 2, -20]]] as const;

const matrix = new Matrix4();
const all = ({ mesh }: ReturnType<typeof fallingLeaves>): { at: Vector3; size: number }[] =>
  Array.from({ length: mesh.count }, (_, i) => {
    mesh.getMatrixAt(i, matrix);
    return { at: new Vector3().setFromMatrixPosition(matrix), size: new Vector3().setFromMatrixScale(matrix).x };
  });

describe('leaves that come off', () => {
  it.each(PLACES)('%s: five to fifteen are in the air, more in a gust, and the others lie there for a while', (_, eye) => {
    const leaves = fallingLeaves(new MeshBasicMaterial(), TREES);
    const at = new Vector3(...eye);
    const inAir: number[] = [];
    for (let t = 0; t < GUSTS_S; t += 1 / 30) {
      leaves.move(t, at);
      const there = all(leaves).filter(({ size }) => size > 0);
      inAir.push(there.filter(({ at: { x, y, z } }) => y > heightAt(x, z) + 0.01).length);
      expect(there.every(({ at: { x, y, z } }) => y > heightAt(x, z) && Math.hypot(x - at.x, z - at.z) < 41), `second ${t}`).toBe(true);
    }
    const sorted = [...inAir].sort((a, b) => a - b);
    expect(sorted.at(-1)!).toBeLessThanOrEqual(15);
    // One may just have come down, or gone behind a house.
    expect(sorted[Math.floor(sorted.length * 0.02)]!).toBeGreaterThanOrEqual(5);
    expect(sorted.at(-1)! - sorted[0]!).toBeGreaterThan(3);
    expect(all(leaves).filter(({ size, at: { x, y, z } }) => size > 0 && y < heightAt(x, z) + 0.01).length).toBeGreaterThan(4);
  });

  it.each([['Entrance A', [-172, 2.5, -20]], ['a tower in the east', [-64, 2, 30]], ['the western shelter', [-213, 2.5, -24]], ['the bus station', [-200, 2.5, -9]]] as const)('beside %s none jumps, vanishes in a moment, or is seen to fall through a wall or a roof', (_, place) => {
    const leaves = fallingLeaves(new MeshBasicMaterial(), TREES);
    const eye = new Vector3(...place);
    leaves.move(0, eye);
    let before = all(leaves);
    for (let t = 1 / 60; t < GUSTS_S; t += 1 / 60) {
      leaves.move(t, eye);
      const now = all(leaves);
      now.forEach(({ at, size }, i) => {
        const [was, which] = [before[i]!, `leaf ${i}, second ${t}`];
        if (size > 0.05 && was.size > 0.05) expect(at.distanceTo(was.at), which).toBeLessThan(0.12);
        if (Math.hypot(was.at.x - eye.x, was.at.z - eye.z) < 30) expect(was.size - size, which).toBeLessThan(0.1);
        if (size > 0) for (const closed of [CLOSED, houses]) expect(closed.inTheWay(at.x, at.y - CLIMB_M, at.z, { r: 0.01, tall: CLIMB_M + 0.01 }), which).toBeNull();
      });
      before = now;
    }
  });

  it('there are none with less motion, from high up and in the station', () => {
    const leaves = fallingLeaves(new MeshBasicMaterial(), TREES);
    const seen = (seconds: number | null, y: number): boolean => (leaves.move(seconds, new Vector3(-172, y, -20)), leaves.mesh.visible);
    expect([seen(1, 2.5), seen(null, 2.5), seen(2, 60), seen(3, -8), seen(4, 2.5)]).toEqual([true, false, false, false, true]);
  });
});
