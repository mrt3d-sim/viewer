import { describe, expect, it } from 'vitest';
import type { Train } from '../contracts/types';
import { makeSnapshot } from '../state/testMessages';
import { createOccupancyBuffer, DWELL_S, formatHeadway, recordRuns, stripModel } from './occupancy';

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
});
