import { describe, expect, it } from 'vitest';
import type { Snapshot } from '../contracts/types';
import { isBusy } from './simTime';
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
