import { describe, expect, it } from 'vitest';
import { dprFor, settlingFactor, START_FACTOR } from './adaptiveDpr';

describe('dprFor (NFR-01, decision 78)', () => {
  it('starts at 1.5', () => {
    expect(dprFor(START_FACTOR)).toEqual([1, 1.5]);
  });

  it('maps the monitor factor onto 1–2 in 0.1 steps', () => {
    expect(dprFor(0)).toEqual([1, 1]);
    expect(dprFor(1)).toEqual([1, 2]);
    expect(dprFor(0.333)).toEqual([1, 1.3]);
  });

  it('clamps factors outside 0–1', () => {
    expect(dprFor(-0.2)).toEqual([1, 1]);
    expect(dprFor(1.4)).toEqual([1, 2]);
  });
});

describe('settlingFactor (decision 78)', () => {
  it('follows the monitor while the frame rate only climbs', () => {
    const settle = settlingFactor(3);
    for (const factor of [0.6, 0.7, 0.8, 0.9, 1, 1, 1]) expect(settle(1, factor)).toBe(factor);
  });

  it('stays at 0 from the third change of direction', () => {
    const settle = settlingFactor(3);
    expect([settle(1, 0.6), settle(-1, 0.5), settle(1, 0.6), settle(1, 0.7)]).toEqual([0.6, 0.5, 0.6, 0.7]);
    expect([settle(-1, 0.6), settle(1, 0.7), settle(1, 0.8)]).toEqual([0, 0, 0]);
  });
});
