import { Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { presetPose } from '../camera/presets';
import type { Platform } from '../contracts/types';
import { cutPlane, setShellView } from '../scene/cutaway';
import { trainsNow } from '../trains/Trains';
import type { RoadNow } from '../world/carFree';
import { CHANGE_MS } from './crowdMath';
import { CUT_M } from './journeys';
import { TOP, type PlatformNow } from './platformLife';
import { FADE_M, Platforms, TALL_M } from './platforms';
import { IN_ROW, standing } from './standing';

const RUSH: RoadNow = { closed: false, minute: 8 * 60, fast: false, jump: false };
const FAST: RoadNow = { ...RUSH, fast: true };
const EYE = new Vector3(...presetPose('platform', false).eye);
const waiting = (...many: number[]): Platform[] => many.map((n, i) => ({ track: i + 1, waiting: n, occupancy: 0 }) as Platform);
const places = (track: 1 | 2): readonly number[] => standing[track].order.slice(0, standing[track].many ?? 0);
const SOFT_S = CHANGE_MS / 1000;

let made: Platforms;
/** From `from` on so many pictures, `step` seconds apart. */
const pictures = (from: number, many: number, now: RoadNow, people: Platform[], step = 0.1, eye = EYE): number => {
  for (let i = 0; i < many; i++) made.update(from + i * step, now, false, new Set(), people, eye);
  return from + many * step;
};
/** Ten wait at track 1 and four at track 2, and from now on they come and go on foot. */
const begin = (light = false): number => {
  made = new Platforms(light);
  made.life.prepare(Infinity);
  return pictures(100, 12, RUSH, waiting(10, 4));
};
afterEach(() => {
  made.dispose();
  setShellView('solid');
});

describe('on the platforms people come and go on foot', () => {
  it('once nobody comes or goes softly any more', () => {
    begin();
    made.dispose();
    made = new Platforms(false);
    made.life.prepare(Infinity);
    made.update(100, RUSH, false, new Set(), waiting(10, 4), EYE);
    made.update(100 + SOFT_S - 0.01, RUSH, false, new Set(), waiting(10, 4), EYE);
    expect(standing[1].many, 'the first ones come in').toBeNull();
    made.update(100 + SOFT_S, RUSH, false, new Set(), waiting(11, 4), EYE);
    expect(standing[1].many, 'and one more').toBeNull();
    made.update(100.01 + 2 * SOFT_S, RUSH, false, new Set(), waiting(11, 4), EYE);
    expect([standing[1].many, standing[2].many]).toEqual([11, 4]);
    expect(places(1)).toEqual(IN_ROW.order.slice(0, 11));
  });

  it('and the number is right soon, however seldom a picture comes', () => {
    const t = begin();
    pictures(t, 6, RUSH, waiting(28, 4), 0.5);
    expect(made.life.waiting(1)).toBe(28);
    expect(made.life.sides[1].stands, 'they are on their way').toHaveLength(10);
    expect(standing[1].many).toBe(10);
  });

  it('while the clock runs fast they come and go softly, where they stand; and nobody changes his place because of that', () => {
    let t = begin();
    // Some walk to the train, so that others stand there than the first ones.
    t = pictures(t, 30, RUSH, waiting(4, 4));
    const [stood, order] = [places(1), standing[1].order];
    expect(stood).not.toEqual(IN_ROW.order.slice(0, stood.length));
    expect([...order].sort((a, b) => a - b), 'each place once').toEqual(IN_ROW.order);
    expect(made.life.going.length).toBeGreaterThan(0);
    expect(made.there).toBe(1);
    t = pictures(t, 1, FAST, waiting(4, 4));
    expect(standing[1]).toEqual({ order, many: null });
    t = pictures(t, 3, FAST, waiting(9, 4));
    expect(made.there).toBeGreaterThan(0.2);
    expect(made.there, 'who is under way goes softly').toBeLessThan(0.7);
    t = pictures(t, 4, FAST, waiting(9, 4));
    expect([made.there, made.life.going]).toEqual([0, []]);
    pictures(t, 12, RUSH, waiting(9, 4));
    expect(standing[1].many).toBe(9);
    expect(places(1)).toEqual(order.slice(0, 9));
    expect(made.there).toBe(1);
  });

  it.each<[string, RoadNow, number]>([['a jump in time', { ...RUSH, jump: true }, 0.1], ['half a minute without a message', { ...RUSH, minute: RUSH.minute + 0.5 }, 0.1], ['three seconds without a picture', RUSH, 3]])('after %s everybody stands there at once', (_, now, later) => {
    let t = begin();
    t = pictures(t, 30, RUSH, waiting(4, 9));
    expect(made.life.going.length).toBeGreaterThan(0);
    made.update(t - 0.1 + later, now, false, new Set(), waiting(60, 2), EYE);
    expect([places(1), places(2)]).toEqual([IN_ROW.order.slice(0, 60), IN_ROW.order.slice(0, 2)]);
    expect(made.life.going).toEqual([]);
  });

  it('nobody sets out for a train whose doors still move', () => {
    const t = begin();
    const update = vi.spyOn(made.life, 'update');
    for (const open of [0, 0.5, 1]) {
      trainsNow[1] = { id: 'A', x: 0, open, state: 'doors_open', load: 0.03 };
      pictures(t, 1, RUSH, waiting(10, 4));
      expect((update.mock.lastCall![1] as PlatformNow).trains).toEqual({ 1: { id: 'A', open: open === 1, off: true, load: 0.03 }, 2: null });
    }
    trainsNow[1] = null;
  });

  it('who has got off stands at one of the next places, also once the clock runs fast; and after a jump in time it is known how many wait', () => {
    let t = begin();
    trainsNow[1] = { id: 'A', x: 0, open: 1, state: 'doors_open', load: 0.01 };
    t = pictures(t, 300, RUSH, waiting(16, 4));
    const { order } = standing[1];
    expect(standing[1]).toEqual({ order, many: 10, others: 6 });
    expect([...order].sort((a, b) => a - b), 'each place once').toEqual(IN_ROW.order);
    expect(made.life.going.flatMap(({ off, waits }) => (off ? [waits!.place] : []))).toEqual(order.slice(10, 16));
    t = pictures(t, 1, FAST, waiting(16, 4));
    expect(standing[1]).toEqual({ order, many: null });
    const people = [{ track: 1, waiting: 20, occupancy: 0.4 } as Platform];
    t = pictures(t, 20, RUSH, people);
    expect(made.life.sides[1]).toMatchObject({ off: 30, stands: { length: 60 } });
    trainsNow[1] = null;
    pictures(t, 1, { ...RUSH, jump: true }, [{ track: 1, waiting: 40, occupancy: 0.4 } as Platform]);
    expect(made.life.sides[1]).toMatchObject({ off: 0, stands: { length: 60 } });
  });

  it('but not with less motion, nor while the station is closed, nor where one sees only the hall', () => {
    let t = begin();
    made.update(null, RUSH, false, new Set(), waiting(10, 4), EYE);
    expect([standing[1].many, made.there]).toEqual([null, 0]);
    t = pictures(t, 12, RUSH, waiting(10, 4));
    expect(standing[1].many).toBe(10);
    made.update(t, RUSH, true, new Set(), waiting(10, 4), EYE);
    expect(standing[1].many).toBeNull();
    t = pictures(t + 0.1, 20, RUSH, waiting(10, 4));
    expect(standing[1].many).toBe(10);
    setShellView('concourse');
    made.update(t, RUSH, false, new Set(), waiting(10, 4), EYE);
    expect([standing[1].many, made.there]).toEqual([null, 0]);
  });

  it('fewer walk along at night and on a phone, and nobody once he would come out after the last train', () => {
    const every = (minute: number): number => {
      const update = vi.spyOn(made.life, 'update');
      made.update(102, { ...RUSH, minute }, false, new Set(), waiting(10, 4), EYE);
      return (update.mock.lastCall![1] as PlatformNow).every;
    };
    begin();
    expect(every(8 * 60)).toBe(12);
    expect(every(21 * 60)).toBe(24);
    expect(every(23 * 60 + 31)).toBe(Infinity);
    begin(true);
    expect(every(8 * 60)).toBe(24);
  });

  it('from the platform one sees them on the stairs as far up as one can look; from over it and in a cut they fade between the floors, and it goes there slowly', () => {
    let t = begin();
    const whole = made.top;
    t = pictures(t, 20, RUSH, waiting(10, 4), 0.1, new Vector3(-17.3, 9.7, 0.6));
    const over = made.top;
    expect(over, 'higher up those of the hall walk').toBeLessThan(CUT_M);
    expect(whole - FADE_M).toBe(TOP);
    pictures(t, 1, RUSH, waiting(10, 4));
    expect(made.top).toBeGreaterThan(over);
    expect(made.top).toBeLessThan(whole);
    t = pictures(t, 20, RUSH, waiting(10, 4));
    expect(made.top).toBe(whole);
    setShellView('platform');
    pictures(t, 20, RUSH, waiting(10, 4), 0.1, new Vector3(0, 90, 0));
    expect(made.top, 'a flat cut slices nobody').toBeCloseTo(cutPlane.constant - TALL_M, 6);
    expect(made.top - FADE_M).toBeGreaterThan(0.5);
  });
});
