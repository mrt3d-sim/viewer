import { describe, expect, it } from 'vitest';
import type { Alert, Snapshot, Train } from '../contracts/types';
import { makeSnapshot } from '../state/testMessages';
import { PAUSE_MS, whatToSay, type Heard } from './whatToSay';

const train = (id: string, state: Train['state'], track: 1 | 2 = 1): Train => ({ id, state, track, load: 0.2, delay_s: 0, position_m: 0, scheduled_departure: '07:08:10' });
const outage: Alert = { id: 'alr-4', key: 'alert.facility_out_of_service', params: { facility_id: 'ESC-P2' }, severity: 'warning', subject: { kind: 'facility', id: 'ESC-P2' }, raised_at: '07:05:00' };
const crowded: Alert = { id: 'alr-5', key: 'alert.platform_crowded', params: { track: 1 }, severity: 'info', subject: { kind: 'platform', id: '1' }, raised_at: '07:05:00' } as unknown as Alert;
const down = [{ id: 'ESC-P2', status: 'out_of_service' }] as Snapshot['facilities'];

/** A listener with a clock of its own: `at` seconds, what the station is like then, and what is said, by key and train or alert. */
function listener() {
  let heard: Heard | null = null;
  return (at: number, over: Partial<Snapshot>, { quiet = false, speed = 1 } = {}): string[] => {
    const next = whatToSay(heard, makeSnapshot(100, over), at * 1000, { quiet, speed });
    heard = next.heard;
    return next.say.map((m) => `${m.key} ${JSON.stringify(m.params)}`.replace(/["{}]/g, ''));
  };
}
const said = (list: string[]) => list.map((s) => s.split(' ')[0] + ' ' + (/id:(TS-\d+)/.exec(s)?.[1] ?? /key:([\w.]+)/.exec(s)?.[1]));

describe('what to say now', () => {
  it('says that a train arrives and leaves, each once, and nothing about the steps between', () => {
    const hear = listener();
    expect(hear(0, { trains: [train('TS-12', 'approaching')] })).toEqual([]);
    expect(hear(20, { trains: [train('TS-12', 'arriving')] })).toEqual([]);
    expect(hear(21, { trains: [train('TS-12', 'doors_open')] })).toEqual(['say.arrived id:TS-12,track:1']);
    expect(hear(40, { trains: [train('TS-12', 'boarding')] })).toEqual([]);
    expect(hear(60, { trains: [train('TS-12', 'doors_closed')] })).toEqual([]);
    expect(hear(80, { trains: [train('TS-12', 'departing')] })).toEqual(['say.left id:TS-12,track:1']);
    expect(hear(100, { trains: [train('TS-12', 'departed')] })).toEqual([]);
    expect(hear(120, { trains: [] })).toEqual([]);
  });

  it('what is there at the start, or after a jump of the clock, is no news', () => {
    const hear = listener();
    expect(hear(0, { trains: [train('TS-12', 'boarding')], alerts: [outage], facilities: down })).toEqual([]);
    expect(hear(20, { sim_time: '09:00:00', trains: [train('TS-40', 'boarding')], alerts: [crowded] })).toEqual([]);
    expect(hear(40, { sim_time: '09:00:20', trains: [train('TS-40', 'departing')], alerts: [crowded] })).toHaveLength(1);
  });

  it('speaks at most every ten seconds; of the trains the newest event wins, and it waits for its turn', () => {
    const hear = listener();
    hear(0, { trains: [train('TS-12', 'boarding'), train('TS-13', 'arriving', 2)] });
    expect(said(hear(1, { trains: [train('TS-12', 'departing'), train('TS-13', 'arriving', 2)] }))).toEqual(['say.left TS-12']);
    expect(hear(2, { trains: [train('TS-12', 'departed'), train('TS-13', 'doors_open', 2), train('TS-14', 'arriving')] })).toEqual([]);
    expect(hear(5, { trains: [train('TS-13', 'boarding', 2), train('TS-14', 'doors_open')] })).toEqual([]);
    expect(hear(1 + PAUSE_MS / 1000 - 0.001, { trains: [train('TS-13', 'boarding', 2), train('TS-14', 'boarding')] })).toEqual([]);
    expect(said(hear(1 + PAUSE_MS / 1000, { trains: [train('TS-13', 'boarding', 2), train('TS-14', 'boarding')] }))).toEqual(['say.arrived TS-14']);
    expect(hear(60, { trains: [train('TS-13', 'boarding', 2), train('TS-14', 'boarding')] })).toEqual([]);
  });

  it('says a fault before a train, all that changed together, and an outage with its alert once', () => {
    const hear = listener();
    hear(0, { trains: [train('TS-12', 'arriving')] });
    const now = { trains: [train('TS-12', 'boarding')], alerts: [outage, crowded], facilities: down };
    expect(said(hear(1, now))).toEqual(['say.fault alert.facility_out_of_service', 'say.fault alert.platform_crowded']);
    expect(said(hear(11, now)), 'the train after it').toEqual(['say.arrived TS-12']);
    expect(said(hear(30, { ...now, alerts: [crowded], facilities: [] }))).toEqual(['say.over alert.facility_out_of_service']);
  });

  it('says an outage that has no alert', () => {
    const hear = listener();
    hear(0, {});
    expect(hear(1, { facilities: down })[0]).toContain('say.fault alert:key:alert.facility_out_of_service');
  });

  it('a fault that came and went during a pause is not said', () => {
    const hear = listener();
    hear(0, { trains: [train('TS-12', 'arriving')] });
    hear(1, { trains: [train('TS-12', 'doors_open')] });
    expect(hear(3, { trains: [train('TS-12', 'doors_open')], alerts: [outage] })).toEqual([]);
    expect(hear(20, { trains: [train('TS-12', 'doors_open')] })).toEqual([]);
  });

  it('while the tour speaks it is quiet; afterwards it says the faults that are still there, no old trains', () => {
    const hear = listener();
    hear(0, { trains: [train('TS-12', 'arriving')] });
    expect(hear(20, { trains: [train('TS-12', 'doors_open')], alerts: [outage] }, { quiet: true })).toEqual([]);
    expect(said(hear(40, { trains: [train('TS-12', 'boarding')], alerts: [outage] }))).toEqual(['say.fault alert.facility_out_of_service']);
    expect(hear(60, { trains: [train('TS-12', 'boarding')], alerts: [outage] })).toEqual([]);
  });

  it.each([
    [9, 1],
    [10, 0],
    [60, 0],
  ])('at %i× it says %i trains, and every fault', (speed, trains) => {
    const hear = listener();
    hear(0, { trains: [train('TS-12', 'arriving')] }, { speed });
    expect(hear(20, { trains: [train('TS-12', 'doors_open')] }, { speed })).toHaveLength(trains);
    expect(hear(40, { trains: [train('TS-12', 'doors_open')], alerts: [outage] }, { speed })).toHaveLength(1);
  });
});
