import { describe, expect, it } from 'vitest';
import type { Snapshot } from '../contracts/types';
import { carFreeAt, crowdedness, roadNow } from './carFree';

const snapshot = (sim_time: string, day_type: Snapshot['clock']['day_type'], mode: Snapshot['clock']['mode'], emitted_at = '2026-12-27T00:30:00Z') =>
  ({ sim_time, emitted_at, clock: { mode, day_type, multiplier: 1, paused: false, seed: 42 } }) as Pick<Snapshot, 'sim_time' | 'emitted_at' | 'clock'>;

describe('carFreeAt', () => {
  it.each([
    ['05:29:59', false],
    ['05:30:00', true],
    ['07:30:00', true],
    ['09:59:59', true],
    ['10:00:00', false],
    ['20:00:00', false],
  ])('on a Sunday at %s: %s', (time, closed) => expect(carFreeAt(snapshot(time, 'weekend_holiday', 'simulated'))).toBe(closed));

  it('in real time the date in Jakarta tells: Sunday has one, Saturday and a holiday in the week have none', () => {
    // 00:30 in Greenwich is 07:30 in Jakarta: 27 December 2026 is a Sunday, the 26th a Saturday, the 25th a holiday.
    const at = (day: number) => carFreeAt(snapshot('07:30:00', 'weekend_holiday', 'realtime', `2026-12-${day}T00:30:00Z`));
    expect([at(25), at(26), at(27)]).toEqual([false, false, true]);
  });

  it('the day begins at midnight in Jakarta, not in Greenwich', () => {
    // Saturday 23:00 in Greenwich is Sunday 06:00 in Jakarta, and Sunday 23:00 there is Monday 06:00.
    expect(carFreeAt(snapshot('06:00:00', 'weekend_holiday', 'realtime', '2026-12-26T23:00:00Z'))).toBe(true);
    expect(carFreeAt(snapshot('06:00:00', 'weekday', 'realtime', '2026-12-27T23:00:00Z'))).toBe(false);
  });

  it.each(['simulated', 'recording'] as const)('%s: without a date a weekend counts as Sunday, a weekday never does', (mode) => {
    expect(carFreeAt(snapshot('07:30:00', 'weekend_holiday', mode, '2026-12-23T00:30:00Z'))).toBe(true);
    expect(carFreeAt(snapshot('07:30:00', 'weekday', mode))).toBe(false);
  });
});

describe('roadNow', () => {
  const sunday = (sim_time: string) => snapshot(sim_time, 'weekend_holiday', 'simulated');

  it('without a snapshot the road is open, as on any other day', () => {
    expect(roadNow(undefined, undefined)).toMatchObject({ closed: false, jump: true });
  });

  it('nobody saw how things came to be: at the first look, and when the clock goes to another hour or day', () => {
    const seven = sunday('07:00:00');
    expect(roadNow(seven, undefined).jump).toBe(true);
    expect(roadNow(seven, seven).jump).toBe(false);
    expect(roadNow(sunday('07:00:01'), seven)).toEqual({ closed: true, minute: 420 + 1 / 60, fast: false, jump: false });
    expect(roadNow(sunday('09:58:00'), seven).jump).toBe(true);
    expect(roadNow(sunday('06:59:00'), seven).jump).toBe(true);
    expect(roadNow(snapshot('07:00:01', 'weekday', 'simulated'), seven)).toMatchObject({ closed: false, jump: true });
    expect(roadNow(snapshot('07:00:01', 'weekend_holiday', 'recording'), seven).jump).toBe(true);
  });

  it('a clock that runs ahead is faster than people walk', () => {
    const s = sunday('07:00:00');
    expect(roadNow({ ...s, clock: { ...s.clock, multiplier: 10 } }, s).fast).toBe(true);
  });
});

describe('crowdedness', () => {
  it('is low at 05:30, full from 06:30 to 09:00, and lower towards 10:00', () => {
    const at = (h: number, m: number): number => crowdedness(h * 60 + m);
    expect([at(5, 30), at(6, 30), at(7, 45), at(9, 0)]).toEqual([0.2, 1, 1, 1]);
    expect(at(6, 0)).toBeCloseTo(0.6);
    expect(at(9, 30)).toBeLessThan(at(9, 10));
    expect(at(9, 59)).toBeLessThan(0.3);
    expect([at(5, 29), at(10, 0)]).toEqual([0, 0]);
  });
});
