import { describe, expect, it } from 'vitest';
import type { Snapshot } from '../contracts/types';
import { dayOfYear, isBusy, nextTrain, seconds } from './simTime';
import { makeSnapshot } from './testMessages';

const at = (sim_time: string, day_type: 'weekday' | 'weekend_holiday' = 'weekday', over: Partial<Snapshot> = {}) =>
  makeSnapshot(1, { sim_time, clock: { day_type, multiplier: 1, paused: false, seed: 1, mode: 'realtime' }, ...over });
const incident = { id: 'inc-1', type: 'facility_out_of_service', facility_id: 'ESC-P2', started_at: '12:00:00' } as Snapshot['incidents'][number];

describe('isBusy', () => {
  it.each([
    ['06:59:59', false],
    ['07:00:00', true],
    ['08:59:59', true],
    ['09:00:00', false],
    ['17:30:00', false],
    ['00:30:00', false],
  ])('weekday %s: %s', (time, busy) => {
    expect(isBusy(at(time))).toBe(busy);
  });

  it('a weekend morning is quiet', () => {
    expect(isBusy(at('07:30:00', 'weekend_holiday'))).toBe(false);
  });

  it('an active incident is worth seeing at any hour, one that is over is not', () => {
    expect(isBusy(at('12:05:00', 'weekend_holiday', { incidents: [incident] }))).toBe(true);
    expect(isBusy(at('12:05:00', 'weekday', { incidents: [{ ...incident, cleared_at: '12:04:00' }] }))).toBe(false);
  });
});

describe('nextTrain', () => {
  const platforms = (...times: (string | undefined)[]) =>
    times.map((next_departure, i) => ({ track: i + 1, waiting: 0, occupancy: 0, crowd_level: 'normal', ...(next_departure && { next_departure }) })) as Snapshot['platforms'];
  const next = (time: string, ...times: (string | undefined)[]) => nextTrain(at(time, 'weekday', { platforms: platforms(...times) }));

  it('the first to come on either track, seven minutes before it leaves, over midnight too', () => {
    expect(next('12:00:00', '12:20:00', '12:10:00')).toEqual({ track: 2, at: seconds('12:03:00') });
    expect(next('23:50:00', '00:05:00', '00:12:00')).toEqual({ track: 1, at: seconds('23:58:00') });
    expect(next('23:50:00', undefined, '00:12:00')).toEqual({ track: 2, at: seconds('24:05:00') });
  });

  it('none while one comes within two minutes or stands at a platform', () => {
    const near = (time: string) => next(time, '12:20:00', '12:10:00') === null;
    expect(['12:00:59', '12:01:00', '12:03:00', '12:09:59'].map(near)).toEqual([false, true, true, true]);
    expect(next('12:10:01', '12:20:00', '12:28:00'), 'the one of track 2 has left').toEqual({ track: 1, at: seconds('12:13:00') });
  });

  it('none when the station is closed', () => {
    expect(next('00:30:00', undefined, undefined)).toBeNull();
  });
});

it.each([
  ['new year in Jakarta, while it is still December in Greenwich', '2026-12-31T17:30:00Z', '00:30:00', 1],
  ['a demo that jumped back over midnight', '2026-12-31T17:30:00Z', '23:50:00', 365],
  ['the last day of a leap year', '2028-12-31T05:00:00Z', '12:00:00', 366],
  ['the summer solstice', '2026-06-21T05:00:00Z', '12:00:00', 172],
])('the day of the year: %s', (_, emitted_at, sim_time, day) => {
  expect(dayOfYear({ emitted_at, sim_time })).toBe(day);
});
