import type { Delta, Snapshot } from '../contracts/types';

export function makeSnapshot(seq = 100, over: Partial<Snapshot> = {}): Snapshot {
  return {
    type: 'snapshot',
    seq,
    station_id: 'BHI',
    sim_time: '07:00:00',
    emitted_at: '2026-11-20T03:00:00Z',
    clock: { day_type: 'weekday', multiplier: 1, paused: false, seed: 42 },
    trains: [],
    platforms: [],
    facilities: [],
    alerts: [],
    incidents: [],
    recent_departures: [],
    ...over,
  };
}

export function makeDelta(seq: number, over: Partial<Delta> = {}): Delta {
  return {
    type: 'delta',
    seq,
    station_id: 'BHI',
    sim_time: '07:00:01',
    emitted_at: '2026-11-20T03:00:01Z',
    ...over,
  };
}
