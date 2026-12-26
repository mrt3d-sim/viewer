import { describe, expect, it } from 'vitest';
import type { Train } from '../contracts/types';
import { makePast, makeSnapshot } from '../state/testMessages';
import { DWELL_S } from '../state/simTime';
import { createOccupancyBuffer, formatHeadway, placeLabels, recordRuns, stripModel } from './occupancy';

const h = (t: string) => t.split(':').reduce((a, x, i) => a + Number(x) * [3600, 60, 1][i]!, 0);
const train = (id: string, sd: string, state: Train['state'], delay_s = 0, track: 1 | 2 = 1): Train => ({
  id, state, track, load: 0.4, delay_s, position_m: 0, scheduled_departure: sd,
});

describe('occupancy buffer', () => {
  it('records the observed arrival at the first doors_open, the departure from recent_departures', () => {
    const buf = createOccupancyBuffer();
    recordRuns(buf, makeSnapshot(1, { sim_time: '07:04:00', trains: [train('TS-12', '07:08:00', 'approaching')] }));
    recordRuns(buf, makeSnapshot(2, { sim_time: '07:05:00', trains: [train('TS-12', '07:08:00', 'doors_open', 60)] }));
    recordRuns(buf, makeSnapshot(3, { sim_time: '07:06:00', trains: [train('TS-12', '07:08:00', 'boarding', 60)] }));
    recordRuns(buf, makeSnapshot(4, {
      sim_time: '07:09:10',
      recent_departures: [{ train_id: 'TS-12', track: 1, scheduled: '07:08:00', actual: '07:09:00' }],
    }));
    const r = buf.runs.get('TS-12|07:08:00')!;
    expect(r).toMatchObject({ schedArr: h('07:08:00') - DWELL_S, schedDep: h('07:08:00'), actArr: h('07:05:00'), actDep: h('07:09:00') });
  });

  it('mid-run join: past runs from recent_departures, a dwelling train estimated from its delay', () => {
    const buf = createOccupancyBuffer();
    recordRuns(buf, makeSnapshot(1, {
      sim_time: '07:06:00',
      recent_departures: [{ train_id: 'TS-11', track: 2, scheduled: '07:01:10', actual: '07:01:10' }],
      trains: [train('TS-12', '07:08:00', 'boarding', 30)],
    }));
    expect(buf.runs.get('TS-11|07:01:10')).toMatchObject({ actArr: h('07:01:10') - DWELL_S, actDep: h('07:01:10'), track: 2 });
    expect(buf.runs.get('TS-12|07:08:00')!.actArr).toBe(h('07:08:30') - DWELL_S);
  });

  it('starts over when the sim clock runs backwards', () => {
    const buf = createOccupancyBuffer();
    recordRuns(buf, makeSnapshot(1, { sim_time: '07:06:00', trains: [train('TS-12', '07:08:00', 'approaching')] }));
    recordRuns(buf, makeSnapshot(2, { sim_time: '05:00:00' }));
    expect(buf.runs.size).toBe(0);
  });

  it('keeps its runs across midnight, on one time line', () => {
    const buf = createOccupancyBuffer();
    const departures = [{ train_id: 'TS-01', track: 1 as const, scheduled: '23:50:00', actual: '23:50:30' }];
    recordRuns(buf, makeSnapshot(1, { sim_time: '23:58:00', recent_departures: departures, trains: [train('TS-02', '00:03:00', 'boarding')] }));
    const incidents = [{ id: 'I1', type: 'facility_out_of_service' as const, facility_id: 'ESC-P2' as const, started_at: '23:59:00' }];
    const s = makeSnapshot(2, { sim_time: '00:01:00', recent_departures: departures, trains: [train('TS-02', '00:03:00', 'boarding')], incidents });
    recordRuns(buf, s);
    const m = stripModel(buf, s);
    expect(m.now).toBe(h('24:01:00'));
    expect(m.runs.map((r) => [r.train, r.schedDep])).toEqual([['TS-01', h('23:50:00')], ['TS-02', h('24:03:00')]]);
    expect(m.headways.map((x) => x.s)).toEqual([750]);
    expect(m.incidents.map((i) => i.at)).toEqual([h('23:59:00')]);
  });

  it('a join just after midnight places the last departures before it', () => {
    const buf = createOccupancyBuffer();
    const s = makeSnapshot(1, { sim_time: '00:05:00', recent_departures: [{ train_id: 'TS-01', track: 1, scheduled: '23:50:00', actual: '23:50:00' }] });
    recordRuns(buf, s);
    expect(stripModel(buf, s).runs.map((r) => r.actDep)).toEqual([-600]);
  });

  it('starts over on a jump forward, so no run stays open from before it', () => {
    const buf = createOccupancyBuffer();
    recordRuns(buf, makeSnapshot(1, { sim_time: '07:06:00', trains: [train('TS-12', '07:08:00', 'boarding')] }));
    const s = makeSnapshot(2, { sim_time: '14:30:00' });
    recordRuns(buf, s);
    expect(stripModel(buf, s).runs).toEqual([]);
  });

  it('starts over with another day type, whose trains are others; midnight is none', () => {
    const at = (sim_time: string, day_type: 'weekday' | 'weekend_holiday') =>
      makeSnapshot(1, { sim_time, clock: { day_type, multiplier: 1, paused: false, seed: 42 }, trains: [train('TS-12', day_type === 'weekday' ? '07:08:00' : '07:10:00', 'boarding')] });
    const buf = createOccupancyBuffer();
    recordRuns(buf, at('07:06:00', 'weekday'));
    recordRuns(buf, at('07:06:00', 'weekend_holiday'));
    expect([...buf.runs.keys()]).toEqual(['TS-12|07:10:00']);
    recordRuns(buf, at('23:59:59', 'weekday'));
    recordRuns(buf, at('00:00:00', 'weekend_holiday'));
    expect(buf.runs.size).toBe(2);
  });

  it('starts over on the return to real time, however near the two times are', () => {
    const buf = createOccupancyBuffer();
    const clock = { day_type: 'weekday' as const, multiplier: 10, paused: false, seed: 42 };
    recordRuns(buf, makeSnapshot(1, { sim_time: '07:06:00', clock: { ...clock, mode: 'simulated' }, trains: [train('TS-12', '07:08:00', 'boarding')] }));
    recordRuns(buf, makeSnapshot(2, { sim_time: '07:09:00', clock: { ...clock, multiplier: 1, mode: 'realtime' } }));
    expect(buf.runs.size).toBe(0);
  });

  it('keeps its runs when a demo mode starts at the same time', () => {
    const buf = createOccupancyBuffer();
    const clock = { day_type: 'weekday' as const, multiplier: 1, paused: false, seed: 42 };
    const trains = [train('TS-12', '07:08:00', 'boarding')];
    recordRuns(buf, makeSnapshot(1, { sim_time: '07:06:00', clock: { ...clock, mode: 'realtime' }, trains }));
    recordRuns(buf, makeSnapshot(2, { sim_time: '07:06:01', clock: { ...clock, paused: true, mode: 'simulated' }, trains }));
    expect(buf.runs.size).toBe(1);
  });

  it('model: window, headways across tracks, incidents; old runs dropped', () => {
    const buf = createOccupancyBuffer();
    const s = makeSnapshot(1, {
      sim_time: '07:10:00',
      recent_departures: [
        { train_id: 'TS-01', track: 1, scheduled: '06:20:00', actual: '06:20:00' },
        { train_id: 'TS-10', track: 1, scheduled: '06:53:50', actual: '06:53:50' },
        { train_id: 'TS-11', track: 2, scheduled: '07:01:10', actual: '07:01:10' },
      ],
      trains: [train('TS-13', '07:13:30', 'approaching', 0, 2), train('TS-20', '07:40:00', 'approaching')],
      incidents: [{ id: 'I1', type: 'facility_out_of_service', facility_id: 'ESC-P2', started_at: '07:05:00' }],
    });
    recordRuns(buf, s);
    const m = stripModel(buf, s);
    expect(m.from).toBe(h('06:40:00'));
    expect(m.to).toBe(h('07:20:00'));
    expect(m.runs.map((r) => r.train)).toEqual(['TS-10', 'TS-11', 'TS-13']);
    expect(m.headways.map((x) => formatHeadway(x.s))).toEqual(['7′20″', '12′20″']);
    expect(m.incidents).toEqual([{ id: 'I1', at: h('07:05:00'), type: 'facility_out_of_service', facility: 'ESC-P2' }]);
    expect(buf.runs.has('TS-01|06:20:00')).toBe(false);
  });

  it('an incident that is on for almost a day does not begin ahead of now', () => {
    const buf = createOccupancyBuffer();
    const s = makeSnapshot(1, { sim_time: '18:00:00', incidents: [{ id: 'I1', type: 'facility_out_of_service', facility_id: 'ESC-P2', started_at: '18:05:00' }] });
    recordRuns(buf, s);
    expect(stripModel(buf, s).incidents).toEqual([]);
  });
});

describe('the time before the page (SIM-31)', () => {
  const stop = (train_id: string, scheduled: string, arrived: string, actual?: string) => ({ train_id, track: 1 as const, scheduled, arrived, ...(actual ? { actual } : {}) });

  it('takes the place of what the page saw of another run, after a jump too small to start over', () => {
    const buf = createOccupancyBuffer();
    const incidents = [{ id: 'I1', type: 'train_delay' as const, train_id: 'TS-12', started_at: '07:01:00' }];
    recordRuns(buf, makeSnapshot(1, {
      sim_time: '07:06:00',
      recent_departures: [{ train_id: 'TS-31', track: 2, scheduled: '07:02:00', actual: '07:02:00' }],
      trains: [train('TS-12', '07:08:00', 'boarding', 600), train('TS-33', '07:09:30', 'boarding', 0, 2), train('TS-35', '07:17:00', 'approaching', 0, 2)],
      incidents,
    }));
    const past = makePast(2, { sim_time: '07:14:00' }, {
      stops: [stop('TS-12', '07:08:00', '07:01:00', '07:08:00')],
      incidents: [{ id: 'I0', type: 'train_delay', train_id: 'TS-10', started_at: '06:50:00', cleared_at: '06:58:00' }],
    });
    recordRuns(buf, past, past);
    const m = stripModel(buf, past);
    expect(m.runs).toMatchObject([{ train: 'TS-12', actArr: h('07:01:00'), actDep: h('07:08:00') }]);
    expect(m.incidents).toEqual([{ id: 'I0', at: h('06:50:00'), type: 'train_delay', train: 'TS-10' }]);
  });

  it('an incident that began after the answer stays, one that is still on too', () => {
    const buf = createOccupancyBuffer();
    const incident = (id: string, started_at: string) => ({ id, type: 'train_delay' as const, train_id: 'TS-12', started_at });
    recordRuns(buf, makeSnapshot(1, { sim_time: '07:06:00', incidents: [incident('I1', '07:05:00'), incident('I2', '07:05:50')] }));
    const now = makeSnapshot(2, { sim_time: '07:06:01' });
    recordRuns(buf, now, makePast(1, { sim_time: '07:05:30', incidents: [incident('I1', '07:05:00')] }));
    expect(stripModel(buf, now).incidents.map((i) => i.id).sort()).toEqual(['I1', 'I2']);
  });

  it('leaves what the page saw after the answer, however late that comes', () => {
    const buf = createOccupancyBuffer();
    recordRuns(buf, makeSnapshot(1, { sim_time: '07:06:00', trains: [train('TS-12', '07:08:00', 'boarding')] }));
    recordRuns(buf, makeSnapshot(2, { sim_time: '07:09:00', recent_departures: [{ train_id: 'TS-12', track: 1, scheduled: '07:08:00', actual: '07:08:20' }] }));
    // By now ten others have left, so the state no longer has it.
    const now = makeSnapshot(3, { sim_time: '07:20:00' });
    recordRuns(buf, now, makePast(1, { sim_time: '07:06:00' }, { stops: [stop('TS-12', '07:08:00', '07:00:50')] }));
    expect(stripModel(buf, now).runs).toMatchObject([{ train: 'TS-12', actArr: h('07:00:50'), actDep: h('07:08:20') }]);
  });

  it('reaches back over midnight', () => {
    const buf = createOccupancyBuffer();
    const past = makePast(1, { sim_time: '00:05:00' }, { from: '22:15:00', stops: [stop('TS-01', '23:50:00', '23:43:00', '23:50:30')] });
    recordRuns(buf, past, past);
    expect(stripModel(buf, past).runs.map((r) => [r.actArr, r.actDep])).toEqual([[-1020, -570]]);
  });

  it.each([
    ['04:50:00', ['04:20:00', '05:00:00']],
    ['05:10:00', ['04:40:00', '05:00:00']],
    ['05:30:00', null],
    ['00:20:00', ['00:00:00', '00:30:00']],
    ['23:55:00', null],
  ] as const)('before the opening the station is closed: %s', (sim_time, closed) => {
    const buf = createOccupancyBuffer();
    const s = makeSnapshot(1, { sim_time });
    recordRuns(buf, s);
    expect(stripModel(buf, s).closed).toEqual(closed && closed.map(h));
  });
});

describe('strip labels (G1)', () => {
  it('an incident label sits left of its line, right of it at the plot edge; headways give way to it and to the now label', () => {
    const p = placeLabels({
      width: 600,
      now: { x: 450, w: 30 },
      incidents: [{ x: 300, w: 100 }, { x: 20, w: 100 }],
      headways: [{ x: 60, w: 30 }, { x: 170, w: 30 }, { x: 195, w: 30 }, { x: 250, w: 30 }, { x: 330, w: 30 }, { x: 470, w: 30 }],
    });
    expect(p.incidents).toEqual([196, 24]);
    expect(p.headways).toEqual([false, true, false, false, true, false]);
  });

  it('an incident label with no free side is left out; its line stays', () => {
    const p = placeLabels({ width: 400, now: { x: 60, w: 30 }, incidents: [{ x: 50, w: 100 }], headways: [] });
    expect(p.incidents).toEqual([null]);
  });
});
