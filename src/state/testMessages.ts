import type { Delta, History, Snapshot } from '../contracts/types';
import type { Past } from './store';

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

/** A state at 07:00:00 with an empty station in the 110 minutes before it. */
export function makePast(seq = 100, over: Partial<Snapshot> = {}, history: Partial<History> = {}): Past {
  const occupancy_pct = Array.from({ length: 441 }, () => 0);
  return {
    ...makeSnapshot(seq, over),
    history: { from: '05:10:00', platforms: [{ track: 1, occupancy_pct }, { track: 2, occupancy_pct }], stops: [], incidents: [], ...history },
  };
}
