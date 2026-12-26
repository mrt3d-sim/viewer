import { describe, expect, it } from 'vitest';
import { makeSnapshot } from '../state/testMessages';
import type { Snapshot, Train } from '../contracts/types';
import { activeIncidentView, arrivalView, dockedTrainView } from './views';

describe('activeIncidentView', () => {
  it('is null without an active incident on a facility with a view', () => {
    expect(activeIncidentView(null)).toBeNull();
    expect(activeIncidentView(makeSnapshot(1))).toBeNull();
    const other = makeSnapshot(1, { incidents: [{ id: 'I1', facility_id: 'LFT-1', started_at: '07:00:00' }] as never });
    expect(activeIncidentView(other)).toBeNull();
    const cleared = makeSnapshot(1, { incidents: [{ id: 'I1', facility_id: 'ESC-P2', started_at: '07:00:00', cleared_at: '07:10:00' }] as never });
    expect(activeIncidentView(cleared)).toBeNull();
  });

  it('is the incident view while ESC-P2 is out', () => {
    const s = makeSnapshot(1, { incidents: [{ id: 'I1', facility_id: 'ESC-P2', started_at: '07:00:00' }] as never });
    expect(activeIncidentView(s)).toBe('incident');
  });
});

const at = (...trains: [number, Train['state']][]) =>
  makeSnapshot(1, { trains: trains.map(([track, state], i) => ({ id: `TS-0${i}`, track, state, position_m: 150, load: 0, delay_s: 0 })) as Train[] });

describe('dockedTrainView', () => {
  it('is null until a train stands with its doors open', () => {
    expect(dockedTrainView(null)).toBeNull();
    expect(dockedTrainView(at([1, 'arriving'], [2, 'doors_closed']))).toBeNull();
  });

  it("is that train's track, track 1 first", () => {
    expect(dockedTrainView(at([2, 'boarding']))).toBe('train-2');
    expect(dockedTrainView(at([2, 'doors_open'], [1, 'boarding']))).toBe('train-1');
  });
});

describe('arrivalView', () => {
  it('is the track of the arriving train, else of a standing one, else of the next to come; the platform when none does', () => {
    expect(arrivalView(at([1, 'boarding'], [2, 'arriving']))).toBe('arrival-2');
    expect(arrivalView(at([2, 'approaching'], [1, 'doors_closed']))).toBe('arrival-1');
    expect(arrivalView(at([2, 'approaching'], [1, 'departing']))).toBe('arrival-2');
    const platforms = [1, 2].map((track) => ({ track, waiting: 0, occupancy: 0, crowd_level: 'normal', next_departure: `12:${10 * (3 - track)}:00` })) as Snapshot['platforms'];
    expect(arrivalView(makeSnapshot(1, { sim_time: '12:00:00', platforms })), 'no train in sight').toBe('arrival-2');
    expect(arrivalView(at([1, 'departed']))).toBe('platform');
    expect(arrivalView(null)).toBe('platform');
  });
});
