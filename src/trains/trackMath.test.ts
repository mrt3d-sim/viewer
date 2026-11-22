import { describe, expect, it } from 'vitest';
import { asTrack, CAR_OFFSETS, isConsistVisible, STOP_POSITION_M, trainCentreX } from './trackMath';

describe('trackMath', () => {
  it('maps position_m to the consist centre x', () => {
    expect(STOP_POSITION_M).toBe(150);
    expect(trainCentreX(150)).toBe(0);
    expect(trainCentreX(450)).toBe(-300);
  });

  it('hides consists whose centre is beyond 210 m', () => {
    expect(isConsistVisible(-209)).toBe(true);
    expect(isConsistVisible(-211)).toBe(false);
    expect(isConsistVisible(209)).toBe(true);
    expect(isConsistVisible(211)).toBe(false);
  });

  it('places six cars 20 m apart around the centre', () => {
    expect(CAR_OFFSETS).toEqual([50, 30, 10, -10, -30, -50]);
  });

  it('narrows contract tracks to 1 | 2', () => {
    expect(asTrack(1)).toBe(1);
    expect(asTrack(2)).toBe(2);
    expect(asTrack(3)).toBeNull();
  });
});
