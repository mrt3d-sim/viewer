import { describe, expect, it } from 'vitest';
import { makeSnapshot } from '../state/testMessages';
import type { Train } from '../contracts/types';
import { activeIncidentView, dockedTrainView } from './views';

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

describe('dockedTrainView', () => {
  const at = (...trains: [number, Train['state']][]) =>
    makeSnapshot(1, { trains: trains.map(([track, state], i) => ({ id: `TS-0${i}`, track, state, position_m: 150, load: 0, delay_s: 0 })) as Train[] });

  it('is null until a train stands with its doors open', () => {
    expect(dockedTrainView(null)).toBeNull();
    expect(dockedTrainView(at([1, 'arriving'], [2, 'doors_closed']))).toBeNull();
  });

  it("is that train's track, track 1 first", () => {
    expect(dockedTrainView(at([2, 'boarding']))).toBe('train-2');
    expect(dockedTrainView(at([2, 'doors_open'], [1, 'boarding']))).toBe('train-1');
  });
});
