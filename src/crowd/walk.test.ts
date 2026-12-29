import { describe, expect, it } from 'vitest';
import { Obstacles } from '../obstacles/obstacles';
import { escalatorHeight, stairHeight, stationObstacles } from '../obstacles/stationObstacles';
import { doorstep, flightOf, PACE, ROW, ROW_S, rowAt, walkOf, type Walk, type Way } from './walk';

const STRIDE = 1.2;
const way = (legs: Way['legs'], more: Partial<Way> = {}): Walk => walkOf({ y: 0, legs, ...more });
interface Row {
  x: number;
  y: number;
  z: number;
  dx: number;
  dz: number;
  phase: number;
  short: number;
  steps: number;
  steep: number;
}
const row = (r: ArrayLike<number>, n = 0): Row => ({ x: r[n * ROW]!, y: r[n * ROW + 1]!, z: r[n * ROW + 2]!, dx: r[n * ROW + 3]!, dz: r[n * ROW + 4]!, phase: r[n * ROW + 5]!, short: r[n * ROW + 6]!, steps: r[n * ROW + 7]!, steep: r[n * ROW + 8]! });
const all = ({ rows }: Walk): Row[] => Array.from({ length: rows.length / ROW }, (_, n) => row(rows, n));
const speeds = (rows: readonly Row[]): number[] => rows.slice(1).map((b, i) => Math.hypot(b.x - rows[i]!.x, b.z - rows[i]!.z) / ROW_S);

describe('a walk', () => {
  it('goes at its pace, and gets there', () => {
    const rows = all(way([[0, 0], [10, 0]]));
    expect(rows[0]).toMatchObject({ x: 0, y: 0, z: 0, dx: 1, dz: 0 });
    expect(rows.at(-1)!.x).toBeCloseTo(10, 5);
    for (const v of speeds(rows).slice(0, -1)) expect(v).toBeCloseTo(PACE, 3);
    expect(rows.at(-2)!.phase - rows[0]!.phase).toBeCloseTo(((rows.length - 2) * ROW_S * PACE) / STRIDE, 3);
  });

  it('begins and ends standing, and looks the way it should there', () => {
    const rows = all(way([[0, 0], [5, 0]], { from: 0, to: Math.PI }));
    expect(rows[0]).toMatchObject({ dx: 0, dz: 1, steps: 0 });
    expect(rows.at(-1)!.dz).toBeCloseTo(-1, 5);
    expect(rows.at(-1)!.steps).toBeCloseTo(0, 5);
    // It turns before it goes, and after it has got there.
    const goes = rows.filter(({ x }) => x > 0.05 && x < 4.95);
    expect(goes.every(({ dx }) => dx > 0.999)).toBe(true);
    // Never faster than somebody can: no jump of the place, and none of what it looks at.
    for (const v of speeds(rows)) expect(v).toBeLessThan(PACE + 0.01);
    rows.slice(1).forEach(({ dx, dz }, i) => expect(Math.acos(Math.min(1, dx * rows[i]!.dx + dz * rows[i]!.dz))).toBeLessThan(0.9));
  });

  it('goes round a corner, slower, and close to it where there is no room to cut it', () => {
    const near = (rows: readonly Row[]): number => Math.min(...rows.map(({ x, z }) => Math.hypot(x - 5, z)));
    const wide = all(way([[0, 0], [5, 0], [5, 5]]));
    expect(near(wide)).toBeGreaterThan(0.1);
    expect(near(wide)).toBeLessThan(0.16);
    expect(Math.min(...speeds(wide))).toBeLessThan(0.9);
    // Nobody may come nearer than 5 cm to the inner side of it.
    const tight = all(way([[0, 0], [5, 0], [5, 5]], { free: (_, [x, z]) => x > 4.95 || z < 0.05 }));
    for (const { x, z } of tight) expect(x > 4.94 || z < 0.06, `${x} ${z}`).toBe(true);
  });

  it('stands where it should, for as long as it should', () => {
    const rows = all(way([[0, 0], [4, 0], { stay: 2 }, [8, 0]]));
    const still = rows.filter(({ steps }) => steps === 0);
    expect(still.length * ROW_S).toBeCloseTo(2, 0);
    for (const { x } of still) expect(x).toBeCloseTo(4, 3);
  });

  it('gives any moment between two rows', () => {
    const walk = way([[0, 0], [10, 0]]);
    expect(row(rowAt(walk, 1.3, new Float32Array(ROW))).x).toBeCloseTo(1.3 * PACE, 3);
    expect(row(rowAt(walk, -5, new Float32Array(ROW))).x).toBe(0);
    expect(row(rowAt(walk, 500, new Float32Array(ROW))).x).toBeCloseTo(10, 5);
  });
});

describe('on the flights of the station', () => {
  /** Where the foot is that stands under the body, and where the other one was and will be: each half of the phase one of them comes down. */
  const UNDER = 0.325 / 1.2;

  it.each([['down', 'STR-P1', false], ['up', 'STR-P3', true], ['down to the hall', 'STR-C1', false]] as const)('each foot comes on the middle of its own tread %s', (_, id, up) => {
    const stair = flightOf(id);
    const [ux, uz] = stair.way;
    const end = (at: number): [number, number] => [stair.foot[0] + ux * at, stair.foot[2] + uz * at];
    const rows = all(walkOf({ y: stair.foot[1] + (up ? 0 : stair.rise), legs: up ? [end(-7), { flight: stair, up, left: 0.5 }, end(stair.long + 5)] : [end(stair.long + 7), { flight: stair, up, left: 0.5 }, end(-5)] }));
    const from = ({ x, z }: Row): number => (x - stair.foot[0]) * ux + (z - stair.foot[2]) * uz;
    expect(rows[0]!.y).toBeCloseTo(stair.foot[1] + (up ? 0 : stair.rise), 5);
    expect(rows.at(-1)!.y).toBeCloseTo(stair.foot[1] + (up ? stair.rise : 0), 5);
    let trodden = 0;
    for (const beat of ['phase', 'short'] as const) rows.slice(1).forEach((b, i) => {
      const a = rows[i]!;
      const half = Math.ceil((a[beat] - UNDER) * 2) / 2 + UNDER;
      if (half >= b[beat] || Math.abs(a.steep) < 1 || Math.abs(b.steep) < 1) return;
      const s = (half - a[beat]) / (b[beat] - a[beat]);
      const at = from(a) + (from(b) - from(a)) * s;
      const y = a.y + (b.y - a.y) * s - stair.foot[1];
      trodden++;
      // The body is over the middle of a tread then, and as high as it.
      expect(((at % 4.5) % 0.3) - 0.15, `${at}`).toBeLessThan(0.03);
      expect(((at % 4.5) % 0.3) - 0.15, `${at}`).toBeGreaterThan(-0.03);
      expect(Math.abs(y - stairHeight(at)), `${at}`).toBeLessThan(0.03);
    });
    expect(trodden).toBeGreaterThan(60);
  });

  it.each([['up', true], ['down', false]] as const)('goes %s the two steps before an entrance with a foot on each of them', (_, up) => {
    const door = doorstep([-168.8, -22.36], [1, 0]);
    const [first, middles] = [door.foot[0], [0.175, 0.525, 0.875]];
    const [out, in_]: [[number, number], [number, number]] = [[-176, -22], [-160, -22]];
    const rows = all(walkOf({ y: up ? 17.55 : 18, legs: [up ? out : in_, { flight: door, up, left: 0.3 }, up ? in_ : out] }));
    expect([rows[0]!.y, rows.at(-1)!.y].map((y) => +y.toFixed(3))).toEqual(up ? [17.55, 18] : [18, 17.55]);
    const trodden = rows.slice(1).flatMap((b, i) => {
      const a = rows[i]!;
      const half = Math.ceil((a.phase - UNDER) * 2) / 2 + UNDER;
      const s = (half - a.phase) / (b.phase - a.phase);
      return s < 1 ? [{ from: a.x + (b.x - a.x) * s - first, over: a.y + (b.y - a.y) * s - 17.55 }] : [];
    }).filter(({ from }) => from > 0 && from < 1.05);
    expect(trodden).toHaveLength(3);
    (up ? trodden : trodden.reverse()).forEach(({ from, over }, i) => {
      expect(Math.abs(from - middles[i]!), `${from}`).toBeLessThan(0.04);
      expect(Math.abs(over - 0.15 * (i + 1)), `${over}`).toBeLessThan(0.02);
    });
  });

  it.each([['ESC-P1', 8], ['ESC-C1', 10]] as const)('stands on one step of %s from its foot to its head, at whatever second it comes', (id, rise) => {
    const flight = flightOf(id);
    const [ux, uz] = flight.way;
    const foot: [number, number] = [flight.foot[0] - ux * 6, flight.foot[2] - uz * 6];
    const first = rise === 8 ? -8.545 : -10.277;
    /** How far the front edge of a step has come that is so far from the middle. */
    const gone = (front: number): number => {
      let sum = 0;
      for (let x = first; x < front - 1e-9; x += 0.001) sum += Math.hypot(0.001, escalatorHeight(rise, x + 0.001) - escalatorHeight(rise, x));
      return sum;
    };
    for (const start of [0, 0.37, 11.2]) {
      const rows = all(walkOf({ y: flight.foot[1], legs: [foot, { flight, up: true, left: 0.22 }], start }));
      const riding = rows.flatMap((r, n) => (r.steps === 0 ? [{ ...r, n }] : []));
      expect(riding.length * ROW_S).toBeGreaterThan(30);
      for (const { x, y, z, n } of riding.filter((_, k) => k % 12 === 1)) {
        const front = (x - flight.foot[0]) * ux + (z - flight.foot[2]) * uz - flight.long / 2 - 0.12;
        expect(y - flight.foot[1]).toBeCloseTo(escalatorHeight(rise, front), 1);
        // The steps go 0.5 m in a second and are 0.4 m apart.
        const off = (((gone(front) - 0.5 * (start + n * ROW_S)) % 0.4) + 0.4) % 0.4;
        expect(Math.min(off, 0.4 - off), `${id} at ${n * ROW_S} s`).toBeLessThan(0.02);
      }
    }
  });

  it('begins in step on an escalator, and ends on a stair, at the height that is asked for', () => {
    const flight = flightOf('ESC-P1');
    const begins = all(walkOf({ y: 0, legs: [{ flight, up: true, left: 0.22, cut: 4.8 }, [flight.foot[0] + 24, flight.foot[2]]], start: 3.3 }));
    expect(begins[0]!.y).toBeGreaterThanOrEqual(4.79);
    expect(begins[0]!.y).toBeLessThan(5.05);
    expect(begins.at(-1)!.y).toBeCloseTo(8, 4);
    const stair = flightOf('STR-P1');
    const ends = all(walkOf({ y: 8, legs: [[stair.foot[0] + 24, 0.8], { flight: stair, up: false, left: 0.5, cut: 4.8 }] }));
    expect(ends.at(-1)!.y).toBeCloseTo(4.8, 1);
    expect(ends.at(-1)!.steps).toBe(1);
  });

  it('has a foot for each step of an escalator, for when it stands still', () => {
    const flight = flightOf('ESC-P1');
    const rows = all(walkOf({ y: 0, legs: [[-42, -1], { flight, up: true, left: 0.22 }, [-12, -1]] }));
    const trodden = rows.slice(1).flatMap((b, i) => {
      const a = rows[i]!;
      const half = Math.ceil((a.phase - UNDER) * 2) / 2 + UNDER;
      const s = (half - a.phase) / (b.phase - a.phase);
      return a.steep === 1 && b.steep === 1 && s < 1 ? [a.y + (b.y - a.y) * s] : [];
    });
    expect(trodden.length).toBeGreaterThan(30);
    // Its steps are 0.4 m apart along a slope of 30 degrees, and at rest the first one is where it comes out.
    trodden.slice(1).forEach((y, i) => expect(y - trodden[i]!).toBeCloseTo(0.2, 1));
    const front = (y: number): number => Array.from({ length: 2000 }, (_, i) => -8.545 + i * 0.01).find((x) => escalatorHeight(8, x) >= y)!;
    const gone = Array.from({ length: Math.round((front(trodden[9]!) + 8.545) / 0.01) }, (_, i) => Math.hypot(0.01, escalatorHeight(8, -8.545 + (i + 1) * 0.01) - escalatorHeight(8, -8.545 + i * 0.01))).reduce((sum, v) => sum + v, 0);
    expect(Math.abs(gone / 0.4 - Math.round(gone / 0.4))).toBeLessThan(0.06);
  });

  it('is nowhere in the way of anything on them', () => {
    const solid = new Obstacles(stationObstacles());
    for (const id of ['STR-P1', 'STR-P2', 'STR-P3', 'STR-C1', 'STR-C2', 'STR-C3', 'STR-C4'] as const) {
      const stair = flightOf(id);
      for (const up of [true, false]) {
        const rows = all(walkOf({ y: 0, legs: [{ flight: stair, up, left: 0.55 }] }));
        // The floor of the street over them belongs to the street.
        const bad = rows.filter(({ steep }) => steep).flatMap(({ x, y, z }) => {
          const floor = solid.ground(x, z, y + 0.1);
          const what = solid.inTheWay(x, floor, z);
          return what ? [`${what.name} at ${x.toFixed(2)} ${floor.toFixed(2)} ${z.toFixed(2)}`] : [];
        });
        expect(bad, id).toEqual([]);
      }
    }
  });
});
