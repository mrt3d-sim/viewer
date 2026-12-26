import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FACILITY_IDS } from '../assets/facilityIds';
import type { Departure, Platform, Snapshot, Train } from '../contracts/types';
import { makePast, makeSnapshot } from '../state/testMessages';
import { createKpiBuffer, facilityCounts, kpis, nextDepartures, recordKpis } from './kpis';
import { isClosed } from '../state/simTime';

const dep = (id: string, scheduled: string, actual = scheduled, track: 1 | 2 = 1): Departure => ({ train_id: id, track, scheduled, actual });
const plat = (track: 1 | 2, waiting: number): Platform => ({ track, waiting, occupancy: 0.1, crowd_level: 'normal' });
const train = (id: string, scheduled_departure: string, state: Train['state'] = 'boarding'): Train => ({
  id,
  state,
  track: 1,
  load: 0.3,
  delay_s: 0,
  position_m: 0,
  scheduled_departure,
});

describe('station KPIs', () => {
  it('a late join reads departures, schedule and on-time from the snapshot alone', () => {
    const buf = createKpiBuffer();
    const s = makeSnapshot(1, {
      sim_time: '07:50:00',
      platforms: [plat(1, 20), plat(2, 42)],
      recent_departures: [
        dep('TS-01', '06:49:00'),
        dep('TS-02', '07:00:00', '07:01:00'),
        dep('TS-03', '07:10:00', '07:11:01'),
        dep('TS-04', '07:40:00', '07:39:30'),
      ],
      trains: [train('TS-05', '07:49:00'), train('TS-06', '07:55:00')],
    });
    recordKpis(buf, s);
    const k = kpis(buf, s);
    // Crowding 0.1 on each side of 100 people (decision 462), whatever the number waiting.
    expect(k.people).toBe(20);
    expect(k.waiting).toBe(62);
    expect(k.departed).toBe(3);
    // TS-02..04 plus the overdue TS-05; TS-06 is later, TS-01 before the hour.
    expect(k.scheduled).toBe(4);
    // ±60 s inclusive: TS-02 (60 s) and TS-04 (−30 s) on time, TS-03 (61 s) late.
    expect(k.onTime).toBe(2);
    // TS-01 left before the hour began, so the snapshot covers the whole hour.
    expect(k.partialFrom).toBeNull();
  });

  it('a clock that runs backwards starts over; departures are counted once', () => {
    const buf = createKpiBuffer();
    const s = makeSnapshot(1, { sim_time: '07:50:00', recent_departures: [dep('TS-01', '07:40:00')] });
    recordKpis(buf, s);
    recordKpis(buf, s);
    expect(kpis(buf, s).departed).toBe(1);
    const restart = makeSnapshot(1, { sim_time: '07:00:00' });
    recordKpis(buf, restart);
    expect(buf.departures.size).toBe(0);
    expect(kpis(buf, restart).partialFrom).toBe(7 * 3600);
  });

  it('soon after the opening the hour is whole: before it nothing left', () => {
    const buf = createKpiBuffer();
    const past = makePast(1, { sim_time: '05:20:00' }, { from: '03:30:00', stops: [{ train_id: 'TS-01', track: 1, scheduled: '05:13:30', arrived: '05:06:30', actual: '05:13:30' }] });
    recordKpis(buf, past, past);
    expect(kpis(buf, past)).toMatchObject({ departed: 1, scheduled: 1, onTime: 1, partialFrom: null });
  });

  it('the hour runs across midnight', () => {
    const buf = createKpiBuffer();
    const recent_departures = [dep('TS-01', '23:20:00'), dep('TS-02', '23:31:30', '23:33:30')];
    recordKpis(buf, makeSnapshot(1, { sim_time: '23:50:00', platforms: [plat(1, 12)], recent_departures }));
    recordKpis(buf, makeSnapshot(2, { sim_time: '23:59:59', platforms: [plat(1, 6)], recent_departures }));
    const s = makeSnapshot(3, { sim_time: '00:06:00', platforms: [plat(1, 2)], recent_departures });
    recordKpis(buf, s);
    expect(kpis(buf, s)).toMatchObject({ departed: 2, scheduled: 2, onTime: 1, partialFrom: 23 * 3600 + 20 * 60 });
  });

  it('a jump forward or the return to real time starts over', () => {
    const buf = createKpiBuffer();
    const clock = { day_type: 'weekday' as const, multiplier: 10, paused: false, seed: 42 };
    recordKpis(buf, makeSnapshot(1, { sim_time: '07:00:00', platforms: [plat(1, 50)], recent_departures: [dep('TS-01', '06:50:00')] }));
    const jumped = makeSnapshot(2, { sim_time: '14:30:00', platforms: [plat(1, 5)], clock: { ...clock, mode: 'simulated' } });
    recordKpis(buf, jumped);
    expect(kpis(buf, jumped)).toMatchObject({ departed: 0, partialFrom: 14.5 * 3600 });
    recordKpis(buf, makeSnapshot(3, { sim_time: '14:32:00', clock: { ...clock, multiplier: 1, mode: 'realtime' } }));
    expect(buf.since).toBe(14 * 3600 + 32 * 60);
  });

  it('the past takes out the departures of another run, not those that the page saw after the answer', () => {
    const buf = createKpiBuffer();
    recordKpis(buf, makeSnapshot(1, { sim_time: '07:50:00', recent_departures: [dep('TS-01', '07:40:00'), dep('TS-02', '07:45:00')] }));
    // Reset with another seed, to a time a few minutes ahead.
    recordKpis(buf, makeSnapshot(3, { sim_time: '07:58:10', recent_departures: [dep('TS-31', '07:55:00'), dep('TS-32', '07:58:05')] }));
    const past = makePast(2, { sim_time: '07:58:00' }, { from: '06:08:00', stops: [{ ...dep('TS-31', '07:55:00'), arrived: '07:48:00' }] });
    recordKpis(buf, makeSnapshot(4, { sim_time: '07:58:11' }), past);
    expect([...buf.departures.values()].map((d) => d.train_id).sort()).toEqual(['TS-31', 'TS-32']);
  });

  it('closed: no trains and no next departure on any platform', () => {
    const next = { ...plat(1, 0), next_departure: '05:06:30' };
    expect(isClosed(makeSnapshot(1, { platforms: [plat(1, 0), plat(2, 0)] }))).toBe(true);
    expect(isClosed(makeSnapshot(1, { platforms: [next, plat(2, 0)] }))).toBe(false);
    expect(isClosed(makeSnapshot(1, { trains: [train('A', '23:31:30')], platforms: [plat(1, 0)] }))).toBe(false);
    // No platforms at all is missing data, not a closed station.
    expect(isClosed(makeSnapshot(1))).toBe(false);
  });

  it('counts 6 escalators, 7 stairs, 3 lifts, 2 gate arrays and 2 door sets in the recording', () => {
    const file = resolve(process.cwd(), 'public/mock/bhi-weekday-am-peak.ndjson');
    const first = JSON.parse(readFileSync(file, 'utf8').split('\n', 1)[0]!) as Snapshot;
    expect(facilityCounts(first).map((c) => c.total)).toEqual([6, 7, 3, 2, 2]);
    expect(first.facilities.map((f) => f.id).sort()).toEqual([...FACILITY_IDS].sort());
  });

  it('facility counts by type and next departures by schedule', () => {
    const s = makeSnapshot(1, {
      facilities: [
        { id: 'ESC-P1', status: 'in_service' },
        { id: 'ESC-P2', status: 'out_of_service' },
        { id: 'LFT-1', status: 'in_service' },
      ],
      trains: [train('B', '07:10:00'), train('A', '07:05:00'), train('C', '07:01:00', 'departed')],
    } as never);
    expect(facilityCounts(s)).toEqual([
      { type: 'escalator', total: 2, inService: 1 },
      { type: 'lift', total: 1, inService: 1 },
    ]);
    expect(nextDepartures(s).map((t) => t.id)).toEqual(['A', 'B']);
  });
});
