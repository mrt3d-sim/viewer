import { describe, expect, it } from 'vitest';
import { dprFor, START_FACTOR } from './adaptiveDpr';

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
