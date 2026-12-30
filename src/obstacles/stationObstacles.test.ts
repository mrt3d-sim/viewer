import { describe, expect, it } from 'vitest';
import { GATE_LANES } from '../scene/gateLanes';
import { CONCOURSE_Y, FACILITY_LAYOUT, facilityRect, PLATFORM_HEIGHT, PLATFORM_Y, PSD_Z, STREET_Y } from '../scene/layout';
import drawn from './drawn.json';
import { metres } from './drawnCells';
import { Obstacles } from './obstacles';
import { stationObstacles } from './stationObstacles';
import { cityGround } from './streetObstacles';
import { unseen } from './testUnseen';

const list = stationObstacles();
const all = new Obstacles([...list, cityGround]);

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
    // The record leaves out the leaves of the screen doors, which move.
    const still = list.filter((one) => !one.name.startsWith('PSD'));
    expect(unseen(all, still, (x, z) => (all.ground(x, z, y) > y - 0.1 ? y : NaN), () => fields)).toEqual([]);
  });
});

describe('what has no field in the record', () => {
  it('a stair has treads of 0.3 m, and a landing of 1.2 m after every twelfth step', () => {
    const { x: [, foot], z } = facilityRect('STR-C1');
    const steps = (from: number): number => Math.round((all.ground(foot - from, (z[0] + z[1]) / 2, STREET_Y) - CONCOURSE_Y) * 6);
    expect([0.1, 3.2, 3.4, 4.4, 4.6, 21.2, 21.4].map(steps)).toEqual([1, 11, 12, 12, 13, 59, 60]);
  });

  it('the flaps of the gates close a lane from 25 to 71 cm over the floor, as the model has them', () => {
    const { gate, line, z } = GATE_LANES[3]!;
    const through = (y: number): number => all.reach([line - 0.5, CONCOURSE_Y + y, z], [line + 0.5, CONCOURSE_Y + y, z], 0.01);
    expect([0.15, 0.35, 0.65, 0.8].map((y) => through(y) === 1), gate).toEqual([true, false, false, true]);
  });

  it('platform and hall have a ceiling', () => {
    const up = (y: number): number => y + 1.5 + all.reach([20, y + 1.5, 4], [20, y + 7, 4], 0.1) * 5.5;
    expect(up(PLATFORM_Y)).toBeCloseTo(PLATFORM_HEIGHT - 0.1, 0);
    expect(up(CONCOURSE_Y)).toBeCloseTo(CONCOURSE_Y + 3, 0);
  });

  it.each([
    ['GATE-1 0', [FACILITY_LAYOUT['GATE-1'].position[0], CONCOURSE_Y, -6.26]],
    ['GATE-1 7', [FACILITY_LAYOUT['GATE-1'].position[0], CONCOURSE_Y, 6.3]],
    ['PSD-1 0', [-57.5, PLATFORM_Y, PSD_Z[1]]],
    ['PSD-2 23', [57.5, PLATFORM_Y, PSD_Z[2]]],
    ['LFT-1 8 +', [6, CONCOURSE_Y, 0]],
    ['LFT-1 0 -', [7.8, PLATFORM_Y, 0]],
  ] as const)('%s is where its name says', (name, [x, y, z]) => {
    expect(all.inTheWay(x, y, z, { r: 0.05, tall: 1.6 })?.name).toBe(name);
  });
});
