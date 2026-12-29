import { describe, expect, it } from 'vitest';
import type { FacilityId } from '../contracts/types';
import type { RoadNow } from '../world/carFree';
import { Passers, type Passer, type Timed } from './passers';

const way = (takes: number, every: number, first: number, needs: Timed['needs'] = []): Timed => ({ rows: new Float32Array(), takes, every, first, needs });
const WAYS = [way(300, 12, 3.2), way(260, 24, 8, ['GATE-1', 'ESC-P2']), way(130, 24, 20)];
const at = (minute: number, more: Partial<RoadNow> = {}): RoadNow => ({ closed: false, minute, fast: false, jump: false, ...more });
const NONE: ReadonlySet<FacilityId> = new Set();
const names = (list: readonly Passer[]): string[] => list.map(({ way: w, n }) => `${w} ${n}`).sort();
/** All moments between two times, a tenth of a second apart. */
function* through(passers: Passers, from: number, until: number, minute: number, { shut = false, out = NONE, ...more }: Partial<RoadNow> & { shut?: boolean; out?: ReadonlySet<FacilityId> } = {}): Generator<{ t: number; now: readonly Passer[] }> {
  for (let t = from; t <= until; t += 0.1) {
    passers.update(t, at(minute + (t - from) / 60, more), shut, out);
    yield { t, now: passers.now };
  }
}

describe('Passers', () => {
  it('has a place in the timetable for everybody who can be under way, and all of them are taken in the rush hour', () => {
    const passers = new Passers(WAYS, false);
    for (const { now } of through(passers, 5000, 5050, 8 * 60)) {
      expect(new Set(now.map(({ slot }) => slot)).size).toBe(now.length);
      expect(now.length).toBeGreaterThanOrEqual(25 + 10 + 5);
      for (const { way: w, since, there } of now) {
        expect(since).toBeGreaterThanOrEqual(0);
        expect(since).toBeLessThan(WAYS[w]!.takes);
        expect(there).toBe(1);
      }
    }
  });

  it('has fewer in the evening, half of them on a phone, and nobody while the station is closed', () => {
    const many = (minute: number, light = false): number => {
      const passers = new Passers(Array.from({ length: 20 }, (_, i) => way(300, 12, i * 0.6)), light);
      passers.update(5000, at(minute, { jump: true }), false, NONE);
      return passers.now.length;
    };
    const full = many(8 * 60);
    expect(many(21 * 60) / full).toBeCloseTo(0.5, 1);
    expect(many(8 * 60, true) / full).toBeCloseTo(0.5, 1);
    expect(many(4 * 60 + 59)).toBe(0);
    expect(many(23 * 60 + 33)).toBe(0);
  });

  it('lets nobody set out before the station opens, nor who would not be at the end of his way before it closes', () => {
    const early = new Passers(WAYS, false);
    for (const { t, now } of through(early, 5000, 5600, 4 * 60 + 58)) for (const { since } of now) expect(t - 5000 - since).toBeGreaterThanOrEqual(120 - 1e-6);
    expect(early.now.length).toBeGreaterThan(0);
    const late = new Passers(WAYS, false);
    let most = 0;
    for (const { t, now } of through(late, 5000, 5900, 23 * 60 + 20)) {
      most = Math.max(most, now.length);
      if (t > 5000 + 12 * 60) expect(now).toEqual([]);
      // They walk to the end of their way.
      for (const { there } of now) expect(there).toBe(1);
    }
    expect(most).toBeGreaterThan(3);
  });

  it('sends nobody new where an escalator stands, and who is under way goes on', () => {
    const passers = new Passers(WAYS, false);
    let before: string[] = [];
    for (const { now } of through(passers, 5000, 5000.05, 8 * 60)) before = names(now);
    for (const { t, now } of through(passers, 5000.1, 5300, 8 * 60, { out: new Set<FacilityId>(['ESC-P2']) })) {
      const second = now.filter(({ way: w }) => w === 1);
      for (const one of names(second)) expect(before).toContain(one);
      if (t < 5010) expect(second.length).toBeGreaterThan(8);
      expect(now.filter(({ way: w }) => w === 0)).not.toEqual([]);
    }
    expect(passers.now.filter(({ way: w }) => w === 1)).toEqual([]);
  });

  it('keeps who is there while the clock runs, and lets them fade when the station closes early or the clock runs fast', () => {
    const passers = new Passers(WAYS, false);
    for (const { now } of through(passers, 5000, 5001, 21 * 60)) expect(now.every(({ there }) => there === 1)).toBe(true);
    passers.update(5001, at(21 * 60), false, NONE);
    passers.update(5001.3, at(21 * 60), true, NONE);
    expect(passers.now.length).toBeGreaterThan(5);
    for (const { there } of passers.now) expect(there).toBeCloseTo(0.5, 1);
    passers.update(5002, at(21 * 60), true, NONE);
    expect(passers.now).toEqual([]);

    const fast = new Passers(WAYS, false);
    fast.update(5000, at(13 * 60, { fast: true, jump: true }), false, NONE);
    const few = fast.now.length;
    fast.update(5000.3, at(17 * 60, { fast: true }), false, NONE);
    expect(fast.now.length).toBeGreaterThan(few);
    expect(Math.min(...fast.now.map(({ there }) => there))).toBeCloseTo(0.5, 1);
  });

  it('stands still for people who ask for less motion', () => {
    const passers = new Passers(WAYS, false);
    passers.update(null, at(8 * 60), false, NONE);
    const before = passers.now.map((one) => ({ ...one }));
    passers.update(null, at(8 * 60 + 1), false, NONE);
    expect(before.length).toBeGreaterThan(30);
    expect(passers.now).toEqual(before);
  });
});
