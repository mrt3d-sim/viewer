import { describe, expect, it } from 'vitest';
import { moment, type Moment } from './drive';
import { MEASURES } from './testVehicles';
import { groundAt } from './thamrin';
import { drivers, STOP_S } from './traffic';
import type { Kind } from './vehicles';

const everybody = await drivers(false, async () => {});
/** Of each line its table, and one of those who drive by it. */
const LINES = [...new Set(everybody.map(({ drive }) => drive))].map((drive, i) => [`${i} ${everybody.find((one) => one.drive === drive)!.kind}`, drive, everybody.find((one) => one.drive === drive)!.kind] as const);
const STEP_S = 0.05;
/** The whole way from end to end. */
const way = (line: (typeof LINES)[number][1]): Moment[] => Array.from({ length: Math.floor(line.takes / STEP_S) }, (_, i) => line.at(i * STEP_S, moment()));

it('there is a line of buses, two of cars and two of scooters on each side', () => {
  expect(LINES.map(([, , kind]) => (kind === 'bus' || kind === 'scooter' ? kind : 'car')).join()).toBe('bus,car,car,scooter,scooter,bus,car,car,scooter,scooter');
});

describe.each(LINES)('on line %s everybody', (_, drive, kind: Kind) => {
  const all = way(drive);
  const pairs = all.slice(1).map((now, i) => [all[i]!, now] as const);

  it('rolls: the rear wheels never slide to their side, the front ones go where they are turned, and they turn as far as the road goes by', () => {
    const { wheels } = MEASURES[kind];
    // Under the middle of each axle, in the way of the vehicle.
    const [front, rear] = [wheels[0]![0], wheels.at(-1)![0]];
    const under = ({ x, z, dx, dz }: Moment, ahead: number): [number, number] => [x + dx * ahead, z + dz * ahead];
    let [aside, off, slip] = [0, 0, 0];
    for (const [was, now] of pairs) {
      if (now.gone - was.gone < 0.05) continue;
      const step = (ahead: number): [along: number, across: number] => {
        const [[ax, az], [bx, bz]] = [under(was, ahead), under(now, ahead)];
        return [(bx - ax) * was.dx + (bz - az) * was.dz, (bz - az) * was.dx - (bx - ax) * was.dz];
      };
      const [along, across] = step(rear);
      aside = Math.max(aside, Math.abs(across / along));
      slip = Math.max(slip, Math.abs(along / (now.gone - was.gone) - 1));
      const [ahead, right] = step(front);
      off = Math.max(off, Math.abs(Math.atan2(right, ahead) - (was.steer + now.steer) / 2));
    }
    expect(aside, 'share of the way that the rear wheels go to their side').toBeLessThan(0.025);
    expect(off, 'radians between the front wheels and their way').toBeLessThan(0.06);
    expect(slip, 'share of the way that the wheels do not turn').toBeLessThan(0.01);
  });

  it('stands on the road with both axles, on its slopes too', () => {
    const { wheels } = MEASURES[kind];
    const off = all.flatMap(({ x, y, z, dx, dz, slope }) => [wheels[0]![0], wheels.at(-1)![0]].map((ahead) => Math.abs(y + slope * ahead - groundAt(x + dx * ahead, z + dz * ahead))));
    expect(Math.max(...off), 'metres').toBeLessThan(0.015);
  });

  it('drives evenly: no jump, slower in a bend, and only a bus ever stands, once, for its ten seconds', () => {
    expect(Math.max(...pairs.map(([was, now]) => Math.abs(now.speed - was.speed))) / STEP_S, 'm/s²').toBeLessThan(2.2);
    const bend = (now: Moment): number => Math.abs(now.steer);
    const straight = all.filter((now) => bend(now) < 0.005);
    const sharp = all.filter((now) => bend(now) > 0.8 * Math.max(...all.map(bend)));
    expect(Math.min(...sharp.map(({ speed }) => speed))).toBeLessThan(0.8 * Math.max(...straight.map(({ speed }) => speed)));
    const still = all.filter(({ speed }) => speed < 0.01).length * STEP_S;
    if (kind === 'bus') expect(Math.abs(still - STOP_S)).toBeLessThan(0.3);
    else expect(Math.min(...all.map(({ speed }) => speed))).toBeGreaterThan(4);
  });

  it('has the brake lamps on while it slows down or stands, and not else', () => {
    const wrong = all.filter((now, i) => {
      // Over a third of a second: at the very step they may be a frame early or late.
      const [before, after] = [all[Math.max(0, i - 3)]!, all[Math.min(all.length - 1, i + 3)]!];
      const slows = (before.speed - after.speed) / (6 * STEP_S);
      return now.speed < 0.01 ? now.brakes < 1 : slows > 0.95 ? now.brakes < 0.5 : slows < 0.45 && now.brakes > 0.5;
    });
    expect(wrong.length * STEP_S, 'seconds').toBeLessThan(0.6);
    expect(all.filter(({ brakes }) => brakes > 0.5).length * STEP_S).toBeGreaterThan(2);
  });

  it('leans out of a bend, on a scooter into it, and dips when it brakes', () => {
    const [right, left] = [1, -1].map((side) => all.filter(({ steer, speed }) => side * steer > 0.02 && speed > 4)) as [Moment[], Moment[]];
    const mean = (list: Moment[], of: (now: Moment) => number): number => list.reduce((sum, now) => sum + of(now), 0) / list.length;
    const into = kind === 'scooter' ? 1 : -1;
    for (const [bend, side] of [[right, 1], [left, -1]] as const) {
      expect(bend.length).toBeGreaterThan(5);
      expect(into * side * mean(bend, ({ lean }) => lean)).toBeGreaterThan(0.004);
    }
    const degrees = (of: (now: Moment) => number): number => (180 / Math.PI) * Math.max(...all.map((now) => Math.abs(of(now))));
    expect(degrees(({ lean }) => lean)).toBeLessThan(kind === 'scooter' ? 10 : 2);
    if (kind === 'scooter') expect(degrees(({ dip }) => dip)).toBe(0);
    else {
      expect(degrees(({ dip }) => dip)).toBeLessThan(1.5);
      expect(mean(all.filter(({ brakes, speed }) => brakes === 1 && speed > 1), ({ dip }) => dip)).toBeGreaterThan(0.003);
    }
  });
});
