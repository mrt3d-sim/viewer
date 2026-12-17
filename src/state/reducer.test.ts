import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Alert, Delta, Departure, Snapshot, StreamMessage, Train } from '../contracts/types';
import { applyMessage, type StationState } from './reducer';
import { makeDelta, makeSnapshot } from './testMessages';

const clock = { day_type: 'weekday', multiplier: 1, paused: false, seed: 42 } as const;

function snap(over: Partial<Snapshot> = {}): Snapshot {
  return {
    type: 'snapshot',
    seq: 100,
    station_id: 'BHI',
    sim_time: '07:00:00',
    emitted_at: '2026-11-20T03:00:00Z',
    clock,
    trains: [],
    platforms: [],
    facilities: [],
    alerts: [],
    incidents: [],
    recent_departures: [],
    ...over,
  };
}

function delta(seq: number, over: Partial<Delta> = {}): Delta {
  return {
    type: 'delta',
    seq,
    station_id: 'BHI',
    sim_time: '07:00:01',
    emitted_at: '2026-11-20T03:00:01Z',
    ...over,
  };
}

function alert(id: string, over: Partial<Alert> = {}): Alert {
  return {
    id,
    key: 'alert.facility_out_of_service',
    params: { facility_id: 'ESC-P2' },
    severity: 'warning',
    subject: { kind: 'facility', id: 'ESC-P2' },
    raised_at: '07:05:00',
    ...over,
  } as Alert;
}

function train(id: string, over: Partial<Train> = {}): Train {
  return {
    id,
    state: 'approaching',
    track: 1,
    load: 0.5,
    delay_s: 0,
    position_m: 10,
    scheduled_departure: '07:10:00',
    ...over,
  } as Train;
}

function dep(n: number): Departure {
  return { train_id: `TS-${n}`, track: 1, scheduled: '07:00:00', actual: '07:00:00' } as Departure;
}

function start(over: Partial<Snapshot> = {}): StationState {
  const r = applyMessage(null, snap(over));
  if (r.kind !== 'applied') throw new Error('expected applied');
  return r.state;
}

function apply(state: StationState | null, msg: StreamMessage): StationState {
  const r = applyMessage(state, msg);
  if (r.kind !== 'applied') throw new Error(`expected applied, got ${r.kind}`);
  return r.state;
}

describe('applyMessage', () => {
  it('delta before any snapshot is dropped', () => {
    expect(applyMessage(null, delta(1)).kind).toBe('dropped');
  });

  it('delta with seq <= snapshot seq is dropped', () => {
    const s = start();
    expect(applyMessage(s, delta(100)).kind).toBe('dropped');
    expect(applyMessage(s, delta(99)).kind).toBe('dropped');
  });

  it('delta seq+2 returns gap {expected, got}', () => {
    expect(applyMessage(start(), delta(102))).toEqual({ kind: 'gap', expected: 101, got: 102 });
  });

  it('delta updates seq, sim_time, emitted_at and clock', () => {
    const next = apply(
      start(),
      delta(101, { sim_time: '07:00:05', clock: { ...clock, paused: true } }),
    );
    expect(next.snapshot.seq).toBe(101);
    expect(next.snapshot.sim_time).toBe('07:00:05');
    expect(next.snapshot.emitted_at).toBe('2026-11-20T03:00:01Z');
    expect(next.snapshot.clock.paused).toBe(true);
    expect(apply(start(), delta(101)).snapshot.clock).toEqual(clock);
  });

  it('train upsert replaces whole item', () => {
    const s = start({ trains: [train('TS-1', { delay_s: 30 }), train('TS-2')] });
    const t = train('TS-1');
    const next = apply(s, delta(101, { trains: [t, train('TS-3')] }));
    expect(next.snapshot.trains).toHaveLength(3);
    expect(next.snapshot.trains.find((x) => x.id === 'TS-1')).toEqual(t);
  });

  it('absent optional fields are cleared on replace', () => {
    const s = start({
      platforms: [
        { track: 1, waiting: 5, occupancy: 0.1, crowd_level: 'normal', next_departure: '07:10:00' },
      ],
    });
    const next = apply(
      s,
      delta(101, { platforms: [{ track: 1, waiting: 6, occupancy: 0.1, crowd_level: 'normal' }] }),
    );
    expect(next.snapshot.platforms[0]).not.toHaveProperty('next_departure');
  });

  it('trains_removed deletes', () => {
    const s = start({ trains: [train('TS-1'), train('TS-2')] });
    const next = apply(s, delta(101, { trains_removed: ['TS-1'] }));
    expect(next.snapshot.trains.map((t) => t.id)).toEqual(['TS-2']);
  });

  it('platform upsert by track', () => {
    const s = start({
      platforms: [
        { track: 1, waiting: 1, occupancy: 0, crowd_level: 'normal' },
        { track: 2, waiting: 2, occupancy: 0, crowd_level: 'normal' },
      ],
    });
    const next = apply(
      s,
      delta(101, { platforms: [{ track: 2, waiting: 40, occupancy: 0.5, crowd_level: 'crowded' }] }),
    );
    expect(next.snapshot.platforms).toHaveLength(2);
    expect(next.snapshot.platforms.find((p) => p.track === 2)?.waiting).toBe(40);
    expect(next.snapshot.platforms.find((p) => p.track === 1)?.waiting).toBe(1);
  });

  it('facility upsert by id', () => {
    const s = start({ facilities: [{ id: 'ESC-P2', status: 'in_service' }] });
    const next = apply(
      s,
      delta(101, { facilities: [{ id: 'ESC-P2', status: 'out_of_service', incident_id: 'inc-1' }] }),
    );
    expect(next.snapshot.facilities).toEqual([
      { id: 'ESC-P2', status: 'out_of_service', incident_id: 'inc-1' },
    ]);
  });

  it('active alert is added; alert with cleared_at leaves snapshot.alerts but stays in alertLog cleared', () => {
    const a = alert('alr-0004');
    const s1 = apply(start(), delta(101, { alerts: [a] }));
    expect(s1.snapshot.alerts).toEqual([a]);
    expect(s1.alertLog).toEqual([{ alert: a, cleared: false }]);

    const done = alert('alr-0004', { cleared_at: '07:06:00' });
    const s2 = apply(s1, delta(102, { alerts: [done] }));
    expect(s2.snapshot.alerts).toEqual([]);
    expect(s2.alertLog).toEqual([{ alert: done, cleared: true }]);
  });

  it('incident with cleared_at leaves snapshot.incidents', () => {
    const inc = { id: 'inc-1', type: 'train_delay', train_id: 'TS-1', started_at: '07:00:00' } as const;
    const s1 = apply(start(), delta(101, { incidents: [inc] }));
    expect(s1.snapshot.incidents).toHaveLength(1);
    const s2 = apply(s1, delta(102, { incidents: [{ ...inc, cleared_at: '07:02:00' }] }));
    expect(s2.snapshot.incidents).toEqual([]);
  });

  it('alertLog is newest first, updates in place, and re-activation flips cleared back', () => {
    let s = apply(start(), delta(101, { alerts: [alert('alr-0004')] }));
    s = apply(s, delta(102, { alerts: [alert('alr-0005')] }));
    expect(s.alertLog.map((l) => l.alert.id)).toEqual(['alr-0005', 'alr-0004']);
    s = apply(s, delta(103, { alerts: [alert('alr-0004', { cleared_at: '07:09:00' })] }));
    expect(s.alertLog.map((l) => [l.alert.id, l.cleared])).toEqual([
      ['alr-0005', false],
      ['alr-0004', true],
    ]);
    s = apply(s, delta(104, { alerts: [alert('alr-0004')] }));
    expect(s.alertLog[1]).toMatchObject({ cleared: false });
    expect(s.snapshot.alerts.map((a) => a.id).sort()).toEqual(['alr-0004', 'alr-0005']);
  });

  it('a reused alert id with a different raised_at is a new log entry (delta)', () => {
    const old = alert('alr-0004', { raised_at: '07:05:00', cleared_at: '07:06:00' });
    let s = apply(start(), delta(101, { alerts: [old] }));
    const fresh = alert('alr-0004', { raised_at: '06:58:00' });
    s = apply(s, delta(102, { alerts: [fresh] }));
    expect(s.alertLog).toEqual([
      { alert: fresh, cleared: false },
      { alert: old, cleared: true },
    ]);
  });

  it('a reused alert id with a different raised_at is a new log entry (snapshot)', () => {
    const old = alert('alr-0004', { raised_at: '07:05:00' });
    let s = apply(start(), delta(101, { alerts: [old] }));
    const fresh = alert('alr-0004', { raised_at: '06:58:00' });
    s = apply(s, snap({ seq: 200, alerts: [fresh] }));
    expect(s.alertLog).toEqual([
      { alert: fresh, cleared: false },
      { alert: old, cleared: true },
    ]);
  });

  it('alertLog is capped at 200, dropping the oldest', () => {
    let s = start();
    for (let i = 0; i < 205; i++) {
      s = apply(s, delta(101 + i, { alerts: [alert(`alr-${i}`)] }));
    }
    expect(s.alertLog).toHaveLength(200);
    expect(s.alertLog[0]?.alert.id).toBe('alr-204');
    expect(s.alertLog[199]?.alert.id).toBe('alr-5');
  });

  it('departures append to recent_departures, capped at 10, newest last', () => {
    const s = start({ recent_departures: [1, 2, 3, 4, 5, 6, 7, 8].map(dep) });
    const next = apply(s, delta(101, { departures: [dep(9), dep(10), dep(11), dep(12)] }));
    expect(next.snapshot.recent_departures.map((d) => d.train_id)).toEqual(
      [3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => `TS-${n}`),
    );
  });

  it('same-seq snapshot replaces', () => {
    const s = start({ recent_departures: [dep(1), dep(2), dep(3)] });
    const next = apply(s, snap({ seq: 100, recent_departures: [dep(9)] }));
    expect(next.snapshot.recent_departures).toHaveLength(1);
  });

  it('lower-seq snapshot replaces (restart)', () => {
    const s = start({ seq: 500 });
    const next = apply(s, snap({ seq: 3 }));
    expect(next.snapshot.seq).toBe(3);
  });

  it('snapshot without a logged active alert marks it cleared', () => {
    const s = apply(start(), delta(101, { alerts: [alert('alr-0004')] }));
    const next = apply(s, snap({ seq: 101 }));
    expect(next.snapshot.alerts).toEqual([]);
    expect(next.alertLog).toHaveLength(1);
    expect(next.alertLog[0]).toMatchObject({ cleared: true });
    expect(next.alertLog[0]?.alert.cleared_at).toBeUndefined();
  });

  it('snapshot adds unseen alerts and updates known ones in place', () => {
    const s = apply(start(), delta(101, { alerts: [alert('alr-0004')] }));
    const updated = alert('alr-0004', { severity: 'critical' });
    const next = apply(s, snap({ seq: 101, alerts: [alert('alr-0009'), updated] }));
    expect(next.alertLog.map((l) => l.alert.id)).toEqual(['alr-0009', 'alr-0004']);
    expect(next.alertLog[1]?.alert.severity).toBe('critical');
    expect(next.alertLog.every((l) => !l.cleared)).toBe(true);
  });

  it('does not mutate input state or message', () => {
    const s = start({ trains: [train('TS-1')] });
    const before = structuredClone(s);
    const d = delta(101, { trains: [train('TS-1', { delay_s: 9 })], alerts: [alert('alr-1')] });
    const dBefore = structuredClone(d);
    applyMessage(s, d);
    expect(s).toEqual(before);
    expect(d).toEqual(dBefore);
  });

  it('a delta that jumps in time or returns to real time drops the departures of the old run; midnight does not', () => {
    const old = { train_id: 'TS-01', track: 1 as const, scheduled: '06:55:00', actual: '06:55:00' };
    const clock = { day_type: 'weekday' as const, multiplier: 1, paused: false, seed: 42 };
    const after = (from: Partial<Snapshot>, to: Partial<Delta>) => {
      const r = applyMessage({ snapshot: makeSnapshot(100, { recent_departures: [old], ...from }), alertLog: [] }, makeDelta(101, to));
      return r.kind === 'applied' ? r.state.snapshot.recent_departures.length : r.kind;
    };
    expect(after({ sim_time: '07:00:00' }, { sim_time: '14:30:00' })).toBe(0);
    expect(after({ sim_time: '07:00:00' }, { sim_time: '06:00:00' })).toBe(0);
    expect(after({ sim_time: '07:00:00', clock: { ...clock, mode: 'simulated' } }, { sim_time: '07:01:00', clock: { ...clock, mode: 'realtime' } })).toBe(0);
    expect(after({ sim_time: '23:59:59' }, { sim_time: '00:00:00' })).toBe(1);
  });

  it('full fixture', () => {
    const file = resolve(process.cwd(), 'public/mock/bhi-weekday-am-peak.ndjson');
    const lines = readFileSync(file, 'utf8').split('\n').filter((l) => l.trim() !== '');
    expect(lines).toHaveLength(3963);
    let state: StationState | null = null;
    for (const line of lines) {
      const r = applyMessage(state, JSON.parse(line) as StreamMessage);
      expect(r.kind).not.toBe('gap');
      if (r.kind === 'applied') state = r.state;
    }
    expect(state).not.toBeNull();
    const final = state as unknown as StationState;
    expect(final.snapshot.sim_time).toBe('07:50:00');
    expect(final.snapshot.seq).toBe(3302);
    const ids = final.alertLog.map((l) => l.alert.id);
    for (const id of ['alr-0002', 'alr-0003']) expect(ids).toContain(id);
    expect(final.alertLog.every((l) => l.cleared)).toBe(true);
    expect(final.snapshot.alerts).toEqual([]);
    expect(final.snapshot.facilities.find((f) => f.id === 'ESC-P2')?.status).toBe('in_service');
  });
});
