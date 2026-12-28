import { describe, expect, it } from 'vitest';
import { asTrack, CAR_OFFSETS, CLIP_X, drawnX, isConsistVisible, STOP_POSITION_M, trainCentreX } from './trackMath';

describe('trackMath', () => {
  it('maps position_m to the consist centre x', () => {
    expect(STOP_POSITION_M).toBe(150);
    expect(trainCentreX(150)).toBe(0);
    expect(trainCentreX(450)).toBe(-300);
  });

  it('hides consists whose centre is more than 60 m past an end wall of the box (x −256.8…143.2)', () => {
    expect(CLIP_X[0]).toBeCloseTo(-256.8);
    expect(CLIP_X[1]).toBeCloseTo(143.2);
    expect(isConsistVisible(-316)).toBe(true);
    expect(isConsistVisible(-318)).toBe(false);
    expect(isConsistVisible(203)).toBe(true);
    expect(isConsistVisible(204)).toBe(false);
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

describe('a train brakes before its stop and pulls away from it, both with 0.8 m/s²', () => {
  /** Metres to the stop as one sees them, `s` seconds before the train stands and after it leaves: the simulator publishes the last 300 m in 40 s, the first 300 m in 30 s. */
  const comes = (s: number): number => -drawnX((-300 * s) / 40, false);
  const leaves = (s: number): number => -drawnX((-300 * s) / 30, true);

  it('is where the simulator has it at the stop, 300 m from there and farther out: nothing jumps', () => {
    for (const leaving of [false, true]) for (const x of [20, 0, -300, -450]) expect(drawnX(x, leaving)).toBe(x);
    expect(comes(39.999)).toBeCloseTo(300, 1);
    expect(leaves(29.999)).toBeCloseTo(300, 1);
  });

  it.each([
    ['comes in at 8.7 m/s and brakes over the last 47 m in 10.8 s', comes, 40, 8.7, 47.1, 10.85],
    ['has 14.2 m/s when it leaves after 126 m in 17.8 s', leaves, 30, 14.2, 126, 17.75],
  ])('%s', (_, metres, all, speed, over, seconds) => {
    const pace = (s: number): number => (metres(s + 0.05) - metres(s - 0.05)) / 0.1;
    expect(metres(seconds)).toBeCloseTo(over, 1);
    for (let s = seconds + 0.2; s < all - 0.1; s += 0.1) expect(pace(s)).toBeCloseTo(speed, 1);
    for (let s = 0.1; s < seconds - 0.2; s += 0.1) expect(pace(s)).toBeCloseTo(0.8 * s, 6);
  });
});
