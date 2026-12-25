import { describe, expect, it } from 'vitest';
import type { Snapshot } from '../contracts/types';
import { isBusy, nextLeaves } from './simTime';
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

describe('nextLeaves', () => {
  const platforms = (...times: (string | undefined)[]) =>
    times.map((next_departure, i) => ({ track: i + 1, waiting: 0, occupancy: 0, crowd_level: 'normal', ...(next_departure && { next_departure }) })) as Snapshot['platforms'];
  const train = (state: string) => [{ id: 'TS-01', track: 1, state, load: 0, delay_s: 0, position_m: 0, scheduled_departure: '12:10:00' }] as Snapshot['trains'];

  it('the earlier of both platforms, over midnight too', () => {
    expect(nextLeaves(at('12:00:00', 'weekday', { platforms: platforms('12:20:00', '12:10:00') }))).toBe('12:10:00');
    expect(nextLeaves(at('23:50:00', 'weekday', { platforms: platforms('00:05:00', '23:58:00') }))).toBe('23:58:00');
    expect(nextLeaves(at('23:50:00', 'weekday', { platforms: platforms('00:05:00', undefined) }))).toBe('00:05:00');
  });

  it.each([
    ['approaching', null],
    ['arriving', null],
    ['doors_open', null],
    ['boarding', null],
    ['doors_closed', null],
    ['departing', '12:10:00'],
    ['departed', '12:10:00'],
  ])('a train that is %s: %s', (state, time) => {
    expect(nextLeaves(at('12:00:00', 'weekday', { trains: train(state), platforms: platforms('12:10:00', '12:20:00') }))).toBe(time);
  });

  it('none when the station is closed', () => {
    expect(nextLeaves(at('00:30:00', 'weekday', { platforms: platforms(undefined, undefined) }))).toBeNull();
  });
});
