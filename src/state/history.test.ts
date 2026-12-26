import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { History, Snapshot } from '../contracts/types';
import { kpiBufferFor, kpis } from '../panel/kpis';
import { parseRecording } from '../source/replaySource';
import { occupancyBufferFor, stripModel } from '../strip/occupancy';
import { near, seconds } from './simTime';
import { createStationStore, type StationStore } from './store';

const messagesOf = (name: string) => parseRecording(readFileSync(`public/mock/${name}.ndjson`, 'utf8')).messages;
const historyOf = (file: string) => JSON.parse(readFileSync(file, 'utf8')) as History;
const PEAK = messagesOf('bhi-weekday-am-peak');
const BEFORE = historyOf('public/mock/bhi-weekday-am-peak.history.json');
/** What the simulator says at 07:04:45 of the same day (`--seed 42 --day-type weekday --start 07:04:45`). */
const LATER = historyOf('test/weekday-070445.history.json');

/** A page: its buffers record from the first message on. */
function page(): StationStore {
  const store = createStationStore();
  occupancyBufferFor(store);
  kpiBufferFor(store);
  return store;
}
const snapshotAt = (time: string) => PEAK.find((m): m is Snapshot => m.type === 'snapshot' && m.sim_time === time)!;
/** The recorded stream after `from`, until `to`. */
function follow(store: StationStore, from: string, to: string): void {
  for (const m of PEAK) if (m.type === 'delta' && m.sim_time > from && m.sim_time <= to) store.receive(m);
}
/** All that a visitor sees of the past, but not whether the page saw a train come. */
function seen(store: StationStore) {
  const s = store.getState().station!.snapshot;
  const strip = stripModel(occupancyBufferFor(store), s);
  return { strip: { ...strip, runs: strip.runs.map((r) => ({ ...r, watched: null })) }, kpis: kpis(kpiBufferFor(store), s) };
}

/** Followed the simulation all the time: from 05:05 on in the file beside the recording, from 06:55 on in this page. */
function watcher(to: string): StationStore {
  const store = page();
  store.receive({ ...snapshotAt('06:55:00'), history: BEFORE });
  follow(store, '06:55:00', to);
  return store;
}

describe('a page that opens now shows what one shows that was open all the time (SIM-31, API-18)', () => {
  it('at once, in the strip and in the key figures', () => {
    const fresh = page();
    fresh.receive({ ...snapshotAt('07:04:45'), history: LATER });
    expect(seen(fresh)).toEqual(seen(watcher('07:04:45')));
    const { strip, kpis: k } = seen(fresh);
    expect(strip.runs[0]!.actArr, 'a train stands at the left edge').toBeLessThanOrEqual(strip.from);
    expect(k.partialFrom).toBeNull();
  });

  it('also when the answer took half a minute', () => {
    const fresh = page();
    fresh.setPast('awaited');
    fresh.receive(snapshotAt('07:04:40'));
    follow(fresh, '07:04:40', '07:05:20');
    fresh.setPast({ ...snapshotAt('07:04:45'), history: LATER });
    expect(seen(fresh)).toEqual(seen(watcher('07:05:20')));
    follow(fresh, '07:05:20', '07:20:00');
    expect(seen(fresh)).toEqual(seen(watcher('07:20:00')));
  });
});

describe.each(['bhi-weekday-am-peak', 'bhi-sunday-car-free', 'bhi-weekday-pm-1630'])('what came before the recording %s', (name) => {
  it('ends where the recording begins', () => {
    const first = messagesOf(name)[0] as Snapshot;
    const history = historyOf(`public/mock/${name}.history.json`);
    const now = seconds(first.sim_time);
    for (const { track, occupancy_pct } of history.platforms) {
      expect(near(history.from, now) + (occupancy_pct.length - 1) * 15).toBe(now);
      expect(occupancy_pct.at(-1)).toBe(Math.round(first.platforms.find((p) => p.track === track)!.occupancy * 100));
    }
    const left = history.stops.filter((s) => s.actual).slice(-first.recent_departures.length);
    expect(left.map((s) => [s.train_id, s.actual])).toEqual(first.recent_departures.map((d) => [d.train_id, d.actual]));
  });
});
