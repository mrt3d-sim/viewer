import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Platform } from '../contracts/types';
import { CROWD_COLOR, CROWD_FULL, CROWD_MAX, CROWD_RIM, crowdMarkerCount, crowdSlots } from './crowdMath';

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

describe('crowd colours', () => {
  it('equal the tokens', () => {
    const css = readFileSync('src/styles/tokens.css', 'utf8');
    const tok = (n: string) => new RegExp(`--color-crowd-${n}-signal:\\s*(#[0-9a-fA-F]{6})`).exec(css)![1]!.toLowerCase();
    expect(CROWD_COLOR.normal.toLowerCase()).toBe(tok('normal'));
    expect(CROWD_COLOR.busy.toLowerCase()).toBe(tok('busy'));
    expect(CROWD_COLOR.crowded.toLowerCase()).toBe(tok('crowded'));
    expect(CROWD_RIM.toLowerCase()).toBe(/--color-sign:\s*(#[0-9a-fA-F]{6})/.exec(css)![1]!.toLowerCase());
  });
});
