import { describe, expect, it } from 'vitest';
import type { Platform } from '../contracts/types';
import { CROWD_FULL, CROWD_LOD_M, CROWD_MAX, crowdLod, crowdLook, crowdMarkerCount, crowdSlots } from './crowdMath';

const p = (waiting: number, occupancy: number): Platform =>
  ({ track: 1, waiting, occupancy, crowd_level: 'normal' }) as Platform;

describe('crowdMarkerCount', () => {
  it('uses the larger of waiting and occupancy x CROWD_FULL, capped', () => {
    expect(CROWD_MAX).toBe(600);
    expect(CROWD_FULL).toBe(150);
    expect(crowdMarkerCount(p(50, 0.5))).toBe(75);
    expect(crowdMarkerCount(p(500, 1))).toBe(500);
    expect(crowdMarkerCount(p(12, 1))).toBe(150);
    expect(crowdMarkerCount(p(0, 0))).toBe(0);
    expect(crowdMarkerCount(p(900, 1))).toBe(600);
  });
});

describe('crowdSlots', () => {
  it('is deterministic and inside the platform bounds on each side', () => {
    for (const track of [1, 2] as const) {
      const a = crowdSlots(track);
      expect(a.length).toBe(CROWD_MAX * 2);
      expect(Array.from(crowdSlots(track))).toEqual(Array.from(a));
      for (let i = 0; i < CROWD_MAX; i++) {
        const x = a[i * 2]!;
        const z = a[i * 2 + 1]!;
        expect(x).toBeGreaterThanOrEqual(-58);
        expect(x).toBeLessThanOrEqual(58);
        expect(Math.abs(z)).toBeGreaterThanOrEqual(2.7);
        expect(Math.abs(z)).toBeLessThanOrEqual(4.5);
        expect(Math.sign(z)).toBe(track === 1 ? -1 : 1);
      }
    }
  });

  it('spreads the first 50 slots along the platform', () => {
    const a = crowdSlots(1);
    const xs = Array.from({ length: 50 }, (_, i) => a[i * 2]!);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThanOrEqual(80);
  });
});

describe('crowdLod', () => {
  it('steps down at the LOD distances', () => {
    expect(crowdLod(0)).toBe(0);
    expect(crowdLod(CROWD_LOD_M[0] - 0.01)).toBe(0);
    expect(crowdLod(CROWD_LOD_M[0])).toBe(1);
    expect(crowdLod(CROWD_LOD_M[1])).toBe(2);
    expect(crowdLod(500)).toBe(2);
  });
});

describe('crowdLook', () => {
  it('is deterministic, uses every variant and keeps yaw and scale within the jitter', () => {
    const a = crowdLook(1, 4);
    expect(crowdLook(1, 4)).toEqual(a);
    expect(new Set(a.variant)).toEqual(new Set([0, 1, 2, 3]));
    for (let i = 0; i < CROWD_MAX; i++) {
      expect(Math.abs(a.yaw[i]! - Math.PI)).toBeLessThanOrEqual(0.4 + 1e-6);
      expect(Math.abs(a.scale[i]! - 1)).toBeLessThanOrEqual(0.06 + 1e-6);
    }
    expect(Math.abs(crowdLook(2, 4).yaw[0]!)).toBeLessThanOrEqual(0.4 + 1e-6);
  });
});
