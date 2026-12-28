import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../config';
import type { Snapshot } from '../contracts/types';
import { kpiBufferFor, kpis } from '../panel/kpis';
import { createStationStore, type Show } from '../state/store';
import { makeSnapshot } from '../state/testMessages';
import { occupancyBufferFor } from '../strip/occupancy';
import { carFreeAt } from '../world/carFree';
import { FakeWebSocket, FakeWebSocketCtor } from './fakeWebSocket';
import { positionAt, START_S } from './replaySource';
import { createSiteSource } from './siteSource';

const TEXT = readFileSync('public/mock/bhi-weekday-am-peak.ndjson', 'utf8');
const SUNDAY = readFileSync('public/mock/bhi-sunday-car-free.ndjson', 'utf8');
const NOW_S = Date.parse('2026-12-22T05:00:00Z') / 1000;
/** 06:55:00 to 07:50:00, and a second until it starts again. The dashboard counts the same. */
const LENGTH = 3301;

const live = (sim_time: string, mode: 'realtime' | 'simulated' = 'realtime', over: Partial<Snapshot> = {}) =>
  makeSnapshot(1, { sim_time, clock: { day_type: 'weekday', multiplier: 1, paused: false, seed: 1, mode }, ...over });

function setup(replay: AppConfig['replay'], load: (show: Show) => Promise<string> = (show) => Promise.resolve(show === 'peak' ? TEXT : SUNDAY)) {
  const store = createStationStore();
  const source = createSiteSource({ store, url: 'ws://api', replay, load, loadPast: () => Promise.resolve(undefined), WebSocketImpl: FakeWebSocketCtor });
  source.start();
  const socket = () => FakeWebSocket.instances.at(-1);
  const first = async (s: Snapshot) => {
    socket()!.open();
    socket()!.message(s);
    await vi.advanceTimersByTimeAsync(0);
  };
  const time = () => store.getState().station?.snapshot.sim_time;
  const people = () => kpis(kpiBufferFor(store), store.getState().station!.snapshot).people;
  return { store, source, socket, first, time, people };
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW_S * 1000 });
  FakeWebSocket.reset();
  history.replaceState(null, '', '/?testHooks=1');
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('positionAt', () => {
  it('counts from t0, round and round, also from a t0 to come', () => {
    expect(positionAt(100, 100, LENGTH)).toBe(0);
    expect(positionAt(100, 1750.5, LENGTH)).toBe(1650.5);
    expect(positionAt(100, 100 + LENGTH, LENGTH)).toBe(0);
    expect(positionAt(100, 90, LENGTH)).toBe(LENGTH - 10);
  });
});

describe('the live site without `replay`', () => {
  it.each([
    ['a quiet hour', live('12:00:00')],
    ['closed', live('00:30:00')],
    ['the peak hour', live('07:30:00')],
    ['a demo', live('12:00:00', 'simulated')],
  ])('%s: real time, and the recording is not even asked for', async (_name, snapshot) => {
    const load = vi.fn(() => Promise.resolve(TEXT));
    const { store, socket, first, time } = setup(null, load);
    expect(store.getState().connection).toBe('connecting');
    await first(snapshot);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(load).not.toHaveBeenCalled();
    expect(socket()!.closeCalls).toBe(0);
    expect(time()).toBe(snapshot.sim_time);
    expect(store.getState()).toMatchObject({ connection: 'connected', replay: null });
    expect(location.search).toBe('?testHooks=1');
  });

  it('nothing of the other world stays in the key figures, the chart and the alerts, either way', async () => {
    const { store, source, first } = setup(null);
    const alert = { id: 'x', key: 'alert.platform_crowded', params: { track: '1' }, severity: 'warning', raised_at: '11:59:00', subject: { kind: 'platform', id: '1' } } as Snapshot['alerts'][number];
    const departed = [{ train_id: 'TS-99', track: 1, scheduled: '11:50:00', actual: '11:50:00' }] as Snapshot['recent_departures'];
    const kpi = kpiBufferFor(store);
    const strip = occupancyBufferFor(store);
    const trains = () => [...kpi.departures.values()].map((d) => d.train_id);
    await first(live('12:00:00', 'realtime', { alerts: [alert], recent_departures: departed }));
    source.see('peak');
    await vi.advanceTimersByTimeAsync(0);
    expect(trains()).not.toContain('TS-99');
    expect(trains()).toContain('TS-14');
    expect([...strip.runs.values()].map((r) => r.train)).not.toContain('TS-99');
    // The outage of 07:05 to 07:12 is part of the recording's own history.
    expect(store.getState().station!.alertLog.map((l) => [l.alert.id, l.cleared])).toEqual([['alr-0002', true]]);

    source.see(null);
    expect(kpi.departures.size + strip.runs.size + strip.incidents.size).toBe(0);
    await first(live('12:00:10', 'realtime', { recent_departures: departed }));
    expect(trains()).toEqual(['TS-99']);
    expect(store.getState().station!.alertLog).toEqual([]);
  });
});

describe('the live site with `replay`', () => {
  it('a t0 plays that second at once, without the api; a tab that slept catches up and it goes round', async () => {
    const { store, time } = setup({ show: 'peak', t0: NOW_S - 600 });
    await vi.advanceTimersByTimeAsync(0);
    expect(FakeWebSocket.instances).toHaveLength(0);
    expect(time()).toBe('07:05:00');
    expect(store.getState().replay).toEqual({ show: 'peak', t0: NOW_S - 600 });
    vi.setSystemTime((NOW_S + 300) * 1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(time()).toBe('07:10:01');
    vi.setSystemTime((NOW_S - 600 + LENGTH + 5) * 1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(time()).toBe('06:55:06');
  });

  it('a t0 whose recording does not load is live', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { store, first } = setup({ show: 'peak', t0: NOW_S }, () => Promise.reject(new Error('404')));
    await vi.advanceTimersByTimeAsync(0);
    await first(live('12:00:00'));
    expect(store.getState()).toMatchObject({ connection: 'connected', replay: null });
  });

  it('the choice of the peak hour stands in the address bar until real time comes back; the rest of it stays', async () => {
    const { store, source, first, time, people, socket } = setup(null);
    await first(live('12:00:00'));
    source.see('peak');
    await vi.advanceTimersByTimeAsync(0);
    expect(socket()!.closeCalls).toBe(1);
    expect(store.getState()).toMatchObject({ connection: 'mock', replay: { show: 'peak', t0: NOW_S - START_S } });
    expect(location.search).toBe(`?testHooks=1&replay=${NOW_S - START_S}`);
    expect(time()).toBe('07:22:30');
    const before = people();
    expect(before).toBeGreaterThan(20);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(time()).toBe('07:22:40');
    expect(people()).toBeGreaterThan(before);
    source.see(null);
    expect(location.search).toBe('?testHooks=1');
    await vi.advanceTimersByTimeAsync(2000);
    expect(time(), 'the recording has stopped').toBeUndefined();
    await first(live('12:00:05'));
    expect(time()).toBe('12:00:05');
    expect(socket()!.closeCalls).toBe(0);
  });

  it('the car-free Sunday is a recording of its own, with a word of its own in the address; from one to the other nothing of the old one stays', async () => {
    const load = vi.fn((show: Show) => Promise.resolve(show === 'peak' ? TEXT : SUNDAY));
    const { store, source, first, time } = setup(null, load);
    const now = () => store.getState().station!.snapshot;
    await first(live('12:00:00'));
    source.see('sunday');
    await vi.advanceTimersByTimeAsync(0);
    const t0 = NOW_S - START_S;
    expect(store.getState()).toMatchObject({ connection: 'mock', replay: { show: 'sunday', t0 } });
    expect(location.search).toBe(`?testHooks=1&carfree=${t0}`);
    expect(time()).toBe('07:22:30');
    expect(carFreeAt(now())).toBe(true);
    expect(now().trains.map((t) => t.state), 'there is a train to see').toEqual(['boarding']);
    source.see('peak');
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getState().replay).toEqual({ show: 'peak', t0 });
    expect(location.search).toBe(`?testHooks=1&replay=${t0}`);
    expect(now().clock.day_type).toBe('weekday');
    expect(carFreeAt(now())).toBe(false);
    source.see('sunday');
    await vi.advanceTimersByTimeAsync(0);
    expect(location.search).toBe(`?testHooks=1&carfree=${t0}`);
    expect(load.mock.calls.flat(), 'each comes over the line once').toEqual(['sunday', 'peak']);
    source.see(null);
    expect(location.search).toBe('?testHooks=1');
  });

  it('its link shows the same second to everybody, and the tour jumps to its next train', async () => {
    history.replaceState(null, '', '/?carfree=1');
    const { store, source, time } = setup({ show: 'sunday', t0: NOW_S - START_S });
    await vi.advanceTimersByTimeAsync(0);
    expect(time()).toBe('07:22:30');
    source.toArrival();
    expect(store.getState().station!.snapshot.trains.map((t) => t.state)).toContain('arriving');
    expect(new URLSearchParams(location.search).get('carfree')).toBe(String(store.getState().replay!.t0));
    expect(store.getState().replay!.show).toBe('sunday');
  });

  it('a recording that does not load leaves real time on, and the address as it is; that it loads and that it failed is known', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let fail: (error: Error) => void = () => undefined;
    const load = vi.fn(() => new Promise<string>((_, reject) => (fail = reject)));
    const { store, source, socket, first, time } = setup(null, load);
    await first(live('12:00:00'));
    source.see('peak');
    expect(store.getState().recording).toBe('loading');
    source.see('peak');
    expect(load, 'one download for all presses').toHaveBeenCalledTimes(1);
    fail(new Error('404'));
    await vi.advanceTimersByTimeAsync(0);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(socket()!.closeCalls).toBe(0);
    expect(time()).toBe('12:00:00');
    expect(store.getState()).toMatchObject({ connection: 'connected', replay: null, recording: 'missing' });
    expect(location.search).toBe('?testHooks=1');
    source.see('peak');
    expect(load, 'the next press tries again').toHaveBeenCalledTimes(2);
    expect(store.getState().recording).toBe('loading');
  });

  it('a link whose recording does not come is live, also when somebody pressed for it meanwhile', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let fail: (error: Error) => void = () => undefined;
    const { store, source, first, time } = setup({ show: 'peak', t0: NOW_S }, () => new Promise((_, reject) => (fail = reject)));
    source.see('peak');
    fail(new Error('503'));
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getState().recording).toBe('missing');
    await first(live('12:00:00'));
    expect(time()).toBe('12:00:00');
  });

  it('another recording that does not come leaves on the one that plays', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { store, source, time } = setup({ show: 'peak', t0: NOW_S - START_S }, (show) => (show === 'peak' ? Promise.resolve(TEXT) : Promise.reject(new Error('404'))));
    await vi.advanceTimersByTimeAsync(0);
    source.see('sunday');
    expect(store.getState().recording).toBe('loading');
    await vi.advanceTimersByTimeAsync(5000);
    expect(FakeWebSocket.instances).toHaveLength(0);
    expect(time()).toBe('07:22:35');
    expect(store.getState()).toMatchObject({ replay: { show: 'peak' }, recording: 'missing' });
  });

  it('a choice made while the recording loads wins; a stopped source plays nothing', async () => {
    let arrive: (text: string) => void = () => undefined;
    const { store, source, first, time } = setup(null, () => new Promise((r) => (arrive = r)));
    await first(live('12:00:00'));
    source.see('peak');
    source.see(null);
    expect(store.getState().recording).toBeNull();
    arrive(TEXT);
    await first(live('12:00:05'));
    expect(time()).toBe('12:00:05');
    source.stop();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(time()).toBe('12:00:05');
  });
});

describe('the jump of the tour to the next arrival', () => {
  const trainsAt = (store: ReturnType<typeof createStationStore>) => store.getState().station!.snapshot.trains.map((t) => `${t.id} ${t.state}`);

  it('goes forward to where the train rolls in, and moves t0 with it', async () => {
    history.replaceState(null, '', '/?replay=1');
    const { store, source, time } = setup({ show: 'peak', t0: NOW_S - START_S - 20 });
    await vi.advanceTimersByTimeAsync(0);
    expect(time()).toBe('07:22:50');
    source.toArrival();
    expect(time()).toBe('07:27:00');
    expect(trainsAt(store)).toContain('TS-01 arriving');
    const t0 = NOW_S - START_S - 20 - 250;
    expect(store.getState().replay).toEqual({ show: 'peak', t0 });
    expect(location.search).toBe(`?replay=${t0}`);
    // It rolls in now: nothing to jump to.
    source.toArrival();
    expect(time()).toBe('07:27:00');
    await vi.advanceTimersByTimeAsync(9_000);
    expect(trainsAt(store)).toContain('TS-01 arriving');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(trainsAt(store)).toContain('TS-01 doors_open');
  });

  it('from the far end of the tunnel too, where the train is arriving but not in sight', async () => {
    const { source, store, time } = setup({ show: 'peak', t0: NOW_S - 1892 });
    await vi.advanceTimersByTimeAsync(0);
    expect(trainsAt(store)).toContain('TS-01 arriving');
    source.toArrival();
    expect(time()).toBe('07:27:00');
  });

  it('never more than five minutes, never round the end, never in real time', async () => {
    // The trains of 07:00:30 and 07:06:30 are six minutes apart.
    const early = setup({ show: 'peak', t0: NOW_S - 372 });
    await vi.advanceTimersByTimeAsync(0);
    early.source.toArrival();
    expect(early.time()).toBe('07:01:12');
    const late = setup({ show: 'peak', t0: NOW_S - 3290 });
    await vi.advanceTimersByTimeAsync(0);
    late.source.toArrival();
    expect(late.time()).toBe('07:49:50');
    const { source, first, time } = setup(null);
    await first(live('12:00:00'));
    source.toArrival();
    expect(time()).toBe('12:00:00');
  });
});
