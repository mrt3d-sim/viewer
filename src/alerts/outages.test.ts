import { describe, expect, it } from 'vitest';
import type { Snapshot } from '../contracts/types';
import { applyMessage, type StationState } from '../state/reducer';
import { makeSnapshot } from '../state/testMessages';
import { FACILITY_LAYOUT } from '../scene/layout';
import { readFixture } from '../trains/fixture';
import { markerFrame, markerPosition, markerScale, outageKey, outOfService, parseOutageKey, PULSE_MS } from './outages';

function stateAt(simTime: string): Snapshot {
  let state: StationState | null = null;
  for (const msg of readFixture()) {
    if (msg.sim_time > simTime) break;
    const r = applyMessage(state, msg);
    if (r.kind === 'applied') state = r.state;
  }
  if (!state) throw new Error('no state');
  return state.snapshot;
}

describe('outOfService', () => {
  it('contains ESC-P2 at 07:05:00 and not at 07:12:00 in the fixture', () => {
    expect(outOfService(stateAt('07:05:00')).has('ESC-P2')).toBe(true);
    expect(outOfService(stateAt('07:12:00')).has('ESC-P2')).toBe(false);
    expect(outOfService(stateAt('07:00:00')).size).toBe(0);
  });
});

describe('outageKey', () => {
  it('pairs each outage with its alert severity, critical when no alert names it', () => {
    const s = makeSnapshot(1, {
      facilities: [
        { id: 'LFT-1', status: 'out_of_service' },
        { id: 'ESC-P2', status: 'out_of_service' },
        { id: 'ESC-P1', status: 'in_service' },
      ],
      alerts: [
        {
          id: 'a1',
          key: 'alert.facility_out_of_service',
          params: { facility_id: 'ESC-P2' },
          severity: 'warning',
          subject: { kind: 'facility', id: 'ESC-P2' },
          raised_at: '07:05:00',
        },
      ],
    });
    const key = outageKey(s);
    expect(key).toBe('ESC-P2:warning|LFT-1:critical');
    expect(parseOutageKey(key)).toEqual([
      { id: 'ESC-P2', severity: 'warning' },
      { id: 'LFT-1', severity: 'critical' },
    ]);
    expect(parseOutageKey('')).toEqual([]);
    expect(outageKey(makeSnapshot(1))).toBe('');
  });

  it('ignores ids outside the station', () => {
    const s = makeSnapshot(1, { facilities: [{ id: 'XYZ-9', status: 'out_of_service' }] });
    expect(outageKey(s)).toBe('');
  });
});

describe('markerFrame', () => {
  it('pulses by severity (critical 3, warning 2, info 0) then holds a steady glow', () => {
    const start = markerFrame(0, 'critical', false);
    expect(start.ringScale).toBeCloseTo(1);
    expect(start.ringOpacity).toBeCloseTo(0.6);
    expect(start.glow).toBe(0);
    expect(markerFrame(400, 'critical', false).glow).toBeCloseTo(1.5);
    expect(markerFrame(200, 'critical', false).glow).toBeCloseTo(0.75);
    const late = markerFrame(PULSE_MS - 1, 'critical', false);
    expect(late.ringScale).toBeGreaterThan(1.7);
    expect(late.ringOpacity).toBeLessThan(0.05);
    expect(markerFrame(2.5 * PULSE_MS, 'critical', false).pulsing).toBe(true);
    expect(markerFrame(2.5 * PULSE_MS, 'warning', false).pulsing).toBe(false);
    expect(markerFrame(1.5 * PULSE_MS, 'warning', false).pulsing).toBe(true);
    expect(markerFrame(0, 'info', false).pulsing).toBe(false);
    const steady = markerFrame(10_000, 'critical', false);
    expect(steady).toEqual(markerFrame(20_000, 'critical', false));
    expect(steady.pulsing).toBe(false);
  });

  it('pulses stop within 4 s and flash at most 3 times per second', () => {
    expect(markerFrame(4000, 'critical', false).pulsing).toBe(false);
    expect(1000 / PULSE_MS).toBeLessThanOrEqual(3);
  });

  it('shows only the steady glow under reduced motion', () => {
    const f = markerFrame(0, 'critical', true);
    expect(f.pulsing).toBe(false);
    expect(f.glow).toBe(1.5);
    expect(f).toEqual(markerFrame(10_000, 'critical', false));
  });
});

describe('markerScale', () => {
  it('keeps the steady ring inside the walls beside an escalator or a stair', () => {
    // OutageMarkers draws the ring 1.8 m wide, its line up to nine tenths of that, and holds it at 1.25.
    const ring = 0.9 * 0.9 * markerFrame(10_000, 'critical', false).ringScale;
    for (const id of ['ESC-P1', 'ESC-P2', 'STR-P1', 'STR-P2', 'STR-P3'] as const)
      expect(ring * markerScale(id), id).toBeLessThan(FACILITY_LAYOUT[id].width / 2);
    expect([markerScale('STR-P3'), markerScale('LFT-1'), markerScale('GATE-1'), markerScale('PSD-1')]).toEqual([1, 1, 1, 1]);
  });
});

describe('markerPosition', () => {
  it('floats over the lower landing of an escalator, on its level', () => {
    const at = (id: 'ESC-P2' | 'ESC-C1' | 'ESC-C2') => markerPosition(id).map((v) => +v.toFixed(6));
    expect(at('ESC-P2')).toEqual([-12.6, 2.1, -1]);
    // 180: rises −X, lower end +X. 90: rises −Z, lower end +Z.
    expect(at('ESC-C1')).toEqual([-144.8, 10.1, -23.66]);
    expect(at('ESC-C2')).toEqual([27.8, 10.1, -27]);
  });

  it('floats before the door of a lift, not in its car, and over the gates, not in the office between them', () => {
    const at = (id: 'LFT-1' | 'LFT-2' | 'LFT-3' | 'GATE-1' | 'GATE-2') => markerPosition(id).map((v) => +v.toFixed(6));
    expect(at('LFT-1')).toEqual([5.15, 2.1, 0]);
    expect(at('LFT-2')).toEqual([-37.05, 10.1, 21.6]);
    expect(at('LFT-3')).toEqual([30.4, 10.1, -31.75]);
    expect(at('GATE-1')).toEqual([-34.8, 10.1, -4.91]);
    expect(at('GATE-2')).toEqual([27.2, 10.1, -4.95]);
    expect(markerPosition('PSD-1')).toEqual([0, 2.1, -4.875]);
  });

  it('stands on the concourse where something comes up from the platform, while that floor is in view', () => {
    const at = (id: 'ESC-P2' | 'LFT-1' | 'ESC-C1') => markerPosition(id, true).map((v) => +v.toFixed(6));
    expect(at('ESC-P2')).toEqual([1.9, 10.1, -1]);
    expect(at('LFT-1')).toEqual([5.15, 10.1, 0]);
    expect(at('ESC-C1'), 'its foot is there').toEqual([-144.8, 10.1, -23.66]);
  });
});
