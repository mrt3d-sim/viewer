import { describe, expect, it } from 'vitest';
import type { Train } from '../contracts/types';
import { createStationStore } from '../state/store';
import { readFixture } from './fixture';
import { TrainInterpolator } from './interpolator';
import { trainCentreX } from './trackMath';

const FRAME = 1000 / 60;

function train(id: string, position_m: number, over: Partial<Train> = {}): Train {
  return { id, position_m, track: 2, state: 'approaching', load: 0, delay_s: 0, ...over } as Train;
}

describe('TrainInterpolator', () => {
  it('moves every train smoothly through the whole fixture at 1x pacing (VIEW-03)', () => {
    const messages = readFixture();
    const store = createStationStore();
    const interp = new TrainInterpolator();
    let t = 0;
    let prevEmitted: number | null = null;
    let prevFrame = new Map<string, number>();
    let maxStep = 0;
    let transitions = 0;
    const lastState = new Map<string, string>();
    let lastTargets = new Map<string, number>();

    const frame = (now: number): void => {
      const s = interp.sample(now);
      const next = new Map<string, number>();
      for (const [id, v] of s) {
        const prev = prevFrame.get(id);
        if (prev !== undefined) maxStep = Math.max(maxStep, Math.abs(v.x - prev));
        next.set(id, v.x);
      }
      prevFrame = next;
    };

    for (const msg of messages) {
      const emitted = Date.parse(msg.emitted_at);
      if (prevEmitted !== null) {
        const until = t + (emitted - prevEmitted);
        let f = t + FRAME;
        for (; f < until; f += FRAME) frame(f);
        t = until;
      }
      prevEmitted = emitted;
      const result = store.receive(msg);
      if (result.kind !== 'applied') continue;
      const snap = store.getState().station!.snapshot;
      // A fixture loop restart or snapshot jump is a snap, not a frame step.
      if (msg.type === 'snapshot') {
        for (const tr of snap.trains) {
          const prev = lastTargets.get(tr.id);
          if (prev !== undefined && Math.abs(trainCentreX(tr.position_m) - prev) > 50) prevFrame.delete(tr.id);
        }
      }
      interp.update(snap.trains, t, snap.clock.paused);
      lastTargets = new Map(snap.trains.map((tr) => [tr.id, trainCentreX(tr.position_m)]));
      for (const tr of snap.trains) {
        const prev = lastState.get(tr.id);
        if (prev !== undefined && prev !== tr.state && (tr.state === 'doors_open' || tr.state === 'departing')) {
          transitions += 1;
        }
        lastState.set(tr.id, tr.state);
      }
    }

    expect(transitions).toBeGreaterThanOrEqual(10);
    expect(maxStep).toBeGreaterThan(0);
    expect(maxStep).toBeLessThanOrEqual(0.5);

    const end = interp.sample(t + interp.windowMs);
    for (const [id, x] of lastTargets) expect(end.get(id)?.x).toBeCloseTo(x, 6);
  });

  it('snaps a target jump over 50 m', () => {
    const interp = new TrainInterpolator();
    interp.update([train('TS-01', 150)], 0, false);
    interp.update([train('TS-01', 450)], 1000, false);
    expect(interp.sample(1000).get('TS-01')?.x).toBe(-300);
  });

  it('snaps a new train and drops absent trains', () => {
    const interp = new TrainInterpolator();
    interp.update([train('TS-01', 200)], 0, false);
    expect(interp.sample(0).get('TS-01')).toEqual({ x: -50, toX: -50, track: 2 });
    interp.update([train('TS-02', 300, { track: 1 })], 1000, false);
    const s = interp.sample(1000);
    expect(s.has('TS-01')).toBe(false);
    expect(s.get('TS-02')).toEqual({ x: -150, toX: -150, track: 1 });
  });

  it('interpolates from the displayed x toward a near target over the window', () => {
    const interp = new TrainInterpolator();
    interp.update([train('TS-01', 150)], 0, false);
    interp.update([train('TS-01', 160)], 1000, false);
    expect(interp.sample(1000).get('TS-01')?.x).toBe(0);
    expect(interp.sample(1000 + interp.windowMs / 2).get('TS-01')?.x).toBeCloseTo(-5, 6);
    expect(interp.sample(1000 + interp.windowMs).get('TS-01')?.x).toBe(-10);
  });

  it('ends exactly at the target, from wherever it set out: the doors go by it (Trains.tsx)', () => {
    for (let ms = 1; ms < 1000; ms += 7) {
      const interp = new TrainInterpolator();
      interp.update([train('TS-01', 165)], 0, false);
      interp.update([train('TS-01', 157.5)], 1000, false);
      interp.update([train('TS-01', 150.3)], 1000 + ms, false);
      const { x, toX } = interp.sample(1000 + ms + interp.windowMs).get('TS-01')!;
      expect(x).toBe(toX);
    }
  });

  it('freezes displayed x at the target while paused', () => {
    const interp = new TrainInterpolator();
    interp.update([train('TS-01', 150)], 0, false);
    interp.update([train('TS-01', 160)], 1000, true);
    const a = interp.sample(1100).get('TS-01')?.x;
    const b = interp.sample(2100).get('TS-01')?.x;
    expect(a).toBe(-10);
    expect(b).toBe(a);
  });

  it('ignores trains on unknown tracks', () => {
    const interp = new TrainInterpolator();
    interp.update([train('TS-01', 150, { track: 7 })], 0, false);
    expect(interp.sample(0).size).toBe(0);
  });

  it('converges the window to the update cadence at 60x pacing', () => {
    const interp = new TrainInterpolator();
    expect(interp.windowMs).toBe(1000);
    for (let i = 0; i < 60; i++) interp.update([train('TS-01', 300 + i * 0.1)], i * FRAME, false);
    expect(interp.windowMs).toBeLessThanOrEqual(40);
    expect(interp.windowMs).toBeGreaterThanOrEqual(16);
  });

  it('does not count updates without position change as arrivals', () => {
    const interp = new TrainInterpolator();
    interp.update([train('TS-01', 300)], 0, false);
    for (let i = 1; i <= 20; i++) interp.update([train('TS-01', 300)], i * 10, false);
    expect(interp.windowMs).toBe(1000);
  });

  it('clamps long gaps to 1500 ms', () => {
    const interp = new TrainInterpolator();
    for (let i = 0; i < 40; i++) interp.update([train('TS-01', 300 + i)], i * 60_000, false);
    expect(interp.windowMs).toBeCloseTo(1500, 3);
  });
});
