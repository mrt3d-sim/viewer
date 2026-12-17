import { describe, expect, it } from 'vitest';
import type { Departure, Platform, Train } from '../contracts/types';
import { makeSnapshot } from '../state/testMessages';
import { createKpiBuffer, facilityCounts, kpis, nextDepartures, recordKpis } from './kpis';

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
    expect(k.waiting).toBe(62);
    expect(k.waitingDelta).toBeNull();
    expect(k.deltaFrom).not.toBeNull();
    expect(k.departed).toBe(3);
    // TS-02..04 plus the overdue TS-05; TS-06 is later, TS-01 before the hour.
    expect(k.scheduled).toBe(4);
    // ±60 s inclusive: TS-02 (60 s) and TS-04 (−30 s) on time, TS-03 (61 s) late.
    expect(k.onTime).toBe(2);
    // TS-01 left before the hour began, so the snapshot covers the whole hour.
    expect(k.partialFrom).toBeNull();
  });

  it('the waiting delta appears once the buffer covers 15 minutes', () => {
    const buf = createKpiBuffer();
    const at = (t: string, n: number) => makeSnapshot(1, { sim_time: t, platforms: [plat(1, n)] });
    recordKpis(buf, at('07:00:00', 10));
    recordKpis(buf, at('07:10:00', 20));
    expect(kpis(buf, at('07:10:00', 20)).waitingDelta).toBeNull();
    recordKpis(buf, at('07:15:00', 28));
    expect(kpis(buf, at('07:15:00', 28)).waitingDelta).toBe(18);
    recordKpis(buf, at('07:26:00', 30));
    expect(kpis(buf, at('07:26:00', 30)).waitingDelta).toBe(10);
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
