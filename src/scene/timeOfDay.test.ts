import { describe, expect, it } from 'vitest';
import { hazeAt, lightFrom, minuteOf, NIGHT_DIM, skyAt, sunAt, SUNRISE_MIN, SUNSET_MIN } from './timeOfDay';

const [JUNE, DECEMBER] = [172, 355];
const DEGREE = Math.PI / 180;

describe('time of day (D1)', () => {
  it.each([
    ['June, from the north', JUNE, 1, 90 - 6.2 - 23.44],
    ['December, from the south', DECEMBER, -1, 90 + 6.2 - 23.44],
  ])('the sun stands where it does over Jakarta: in the east in the morning, in the west in the evening, at noon in %s', (_, day, side, high) => {
    const [morning, evening] = [sunAt(8 * 60, day), sunAt(16 * 60, day)];
    expect(morning[2]).toBeGreaterThan(0.5);
    expect(evening[2]).toBeLessThan(-0.5);
    const noon = Array.from({ length: 121 }, (_, i) => sunAt(11 * 60 + i, day)).reduce((a, b) => (b[1] > a[1] ? b : a));
    expect(Math.asin(noon[1]) / DEGREE, 'how high').toBeCloseTo(high, 0);
    expect(Math.sign(noon[0])).toBe(side);
    // Within half an hour of the hours of D1.
    const up = Array.from({ length: 1440 }, (_, min) => min).filter((min) => sunAt(min, day)[1] > 0);
    for (const [min, at] of [[up[0]!, SUNRISE_MIN], [up.at(-1)!, SUNSET_MIN]] as const) expect(Math.abs(min - at)).toBeLessThan(30);
    for (const d of [morning, noon, evening]) expect(Math.hypot(...d)).toBeCloseTo(1, 6);
  });

  it.each([[45, 12 * 60 + 7], [307, 11 * 60 + 36]])('on day %i the sun is highest when a sundial would say noon', (day, noon) => {
    const best = Array.from({ length: 121 }, (_, i) => 11 * 60 + i).reduce((a, b) => (sunAt(b, day)[1] > sunAt(a, day)[1] ? b : a));
    expect(Math.abs(best - noon)).toBeLessThanOrEqual(2);
  });

  it('the haze is thicker at both rush hours than at noon, and thinnest on a day off', () => {
    const [morning, noon, evening] = [450, 720, 1050].map((min) => hazeAt(min, false)) as [number, number, number];
    expect(noon).toBeCloseTo(1, 1);
    for (const rush of [morning, evening]) expect(rush).toBeGreaterThan(1.5);
    for (const min of [450, 720, 1050]) expect(hazeAt(min, true)).toBeLessThan(noon);
  });

  it('the key light never jumps, also not where the moon takes over from the sun', () => {
    for (let min = 0; min < 1440; min += 0.25) {
      for (const day of [JUNE, DECEMBER]) {
        const [a, b] = [lightFrom(min, day), lightFrom(min + 0.25, day)];
        expect(Math.hypot(...a.map((v, i) => v - b[i]!)), `${min}`).toBeLessThan(0.03);
        expect(a[1], `${min}: from above, or its shadows had no end`).toBeGreaterThan(0.07);
      }
    }
    expect(lightFrom(SUNSET_MIN + 30, JUNE)).toEqual(lightFrom(0, DECEMBER).map((v) => expect.closeTo(v)));
  });

  it('day between sunrise and sunset, a dimmer bluish key light at night that is never black', () => {
    expect(skyAt(339).day).toBe(false);
    expect(skyAt(340).day).toBe(true);
    expect(skyAt(1069).day).toBe(true);
    expect(skyAt(1070).day).toBe(false);
    const night = skyAt(23 * 60);
    const noon = skyAt(12 * 60);
    expect(night.sunIntensity).toBeLessThan(noon.sunIntensity / 4);
    expect(night.horizon.getHex()).not.toBe(0);
    expect(night.zenith.b).toBeGreaterThan(night.zenith.r);
  });

  it('warm low sun at the ends of the day, neutral at noon', () => {
    const dawn = skyAt(SUNRISE_MIN + 10).sunColor;
    const noon = skyAt(12 * 60).sunColor;
    expect(dawn.r - dawn.b).toBeGreaterThan(noon.r - noon.b);
  });

  it('dims the interior only outside service hours (00:00–05:00)', () => {
    expect(skyAt(0).interior).toBe(NIGHT_DIM);
    expect(skyAt(4 * 60 + 59).interior).toBe(NIGHT_DIM);
    expect(skyAt(5 * 60).interior).toBe(1);
    expect(skyAt(23 * 60 + 59).interior).toBe(1);
  });

  it('reads the minute of an HH:MM:SS sim time', () => {
    expect(minuteOf('07:08:58')).toBe(428);
    expect(minuteOf(null)).toBeNull();
    expect(minuteOf('')).toBeNull();
    expect(skyAt(1440 + 60).interior).toBe(NIGHT_DIM);
  });
});
