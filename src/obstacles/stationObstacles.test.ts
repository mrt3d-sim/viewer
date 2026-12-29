import { describe, expect, it } from 'vitest';
import { CONCOURSE_Y, PLATFORM_Y, STREET_Y } from '../scene/layout';
import drawn from './drawn.json';
import { metres, PER_M } from './drawnCells';
import { Obstacles, type Height, type Obstacle, type Spot } from './obstacles';
import { stationObstacles } from './stationObstacles';
import { cityGround } from './streetObstacles';

const list = stationObstacles();
const all = new Obstacles([...list, cityGround]);
const heightAt = (height: Height, [x, z]: Spot): number => (typeof height === 'number' ? height : height(x, z));

/** The fields in which something shows, from the rows that `scripts/drawn.ts` has written. */
function fieldsOf(rows: readonly number[][]): Set<string> {
  const fields = new Set<string>();
  for (const [k, first, ...runs] of rows) {
    let i = first!;
    runs.forEach((many, n) => {
      if (n % 2 === 0) for (let x = i; x < i + many; x++) fields.add(`${x} ${k}`);
      i += many;
    });
  }
  return fields;
}

/** Along its outline, every 25 cm. */
function outline({ at, r }: Obstacle): Spot[] {
  if (r) return Array.from({ length: 12 }, (_, i) => [at[0]![0] + Math.cos((i * Math.PI) / 6) * r, at[0]![1] + Math.sin((i * Math.PI) / 6) * r]);
  return at.flatMap(([ax, az], i) => {
    const [bx, bz] = at[(i + 1) % at.length]!;
    const many = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.25));
    return Array.from({ length: many }, (_, n): Spot => [ax + ((bx - ax) * n) / many, az + ((bz - az) * n) / many]);
  });
}

describe.each([['platform', PLATFORM_Y], ['concourse', CONCOURSE_Y], ['street', STREET_Y]] as const)('what is solid in the station, %s', (name, y) => {
  const fields = fieldsOf(drawn[name]);

  it('has all that is drawn at the height of a body', () => {
    expect(fields.size).toBeGreaterThan(1000);
    const missing = [...fields].flatMap((key) => {
      const [i, k] = key.split(' ').map(Number) as [number, number];
      return all.inTheWay(metres(i), y, metres(k), { r: 0.1, tall: 1.8 }) ? [] : [`${metres(i).toFixed(2)} ${metres(k).toFixed(2)}`];
    });
    expect(missing).toEqual([]);
  });

  it('has nothing that nobody sees', () => {
    const shows = ([x, z]: Spot): boolean => {
      const [i, k] = [Math.floor(x * PER_M), Math.floor(z * PER_M)];
      for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) if (fields.has(`${i + a} ${k + b}`)) return true;
      return false;
    };
    const walked = ([x, z]: Spot): boolean => all.ground(x, z, y) > y - 0.1 && !all.inTheWay(x, y, z, { r: 0.05, tall: 1.8 });
    // The record leaves out the leaves of the screen doors, which move.
    const unseen = list.filter((one) => !one.name.startsWith('PSD')).flatMap((one) =>
      outline(one)
        .filter((at) => heightAt(one.high, at) > y + 0.3 && heightAt(one.low, at) < y + 1.8)
        // Only where somebody could stand beside it.
        .filter(([x, z]) => ([[0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]] as const).some(([dx, dz]) => walked([x + dx, z + dz])))
        .filter((at) => !shows(at))
        .map(([x, z]) => `${one.name} ${x.toFixed(2)} ${z.toFixed(2)}`),
    );
    expect(unseen).toEqual([]);
  });
});
