import { describe, expect, it } from 'vitest';
import { lightMinute, minuteOf, NIGHT_DIM, setPictureMinute, skyAt, SUNRISE_MIN, SUNSET_MIN } from './timeOfDay';

describe('time of day (D1)', () => {
  it('rises in the east at 05:40, stands high at noon, sets in the west at 17:50', () => {
    expect(SUNRISE_MIN).toBe(340);
    expect(SUNSET_MIN).toBe(1070);
    const morning = skyAt(7 * 60).sunDir;
    const noon = skyAt(11 * 60 + 45).sunDir;
    const evening = skyAt(17 * 60).sunDir;
    expect(morning[2]).toBeGreaterThan(0.5);
    expect(noon[1]).toBeGreaterThan(0.95);
    expect(evening[2]).toBeLessThan(-0.5);
    for (const d of [morning, noon, evening]) expect(Math.hypot(...d)).toBeCloseTo(1, 6);
  });

  it('the key light never jumps, also not where the moon takes over from the sun', () => {
    for (let min = 0; min < 1440; min += 0.25) {
      const [a, b] = [skyAt(min).sunDir, skyAt(min + 0.25).sunDir];
      expect(Math.hypot(...a.map((v, i) => v - b[i]!)), `${min}`).toBeLessThan(0.03);
    }
    expect(skyAt(SUNSET_MIN + 30).sunDir).toEqual(skyAt(0).sunDir.map((v) => expect.closeTo(v)));
  });

  it('a picture may have a light of its own', () => {
    setPictureMinute(1070.5);
    expect([lightMinute('07:08:58'), lightMinute(null)]).toEqual([1070.5, 1070.5]);
    setPictureMinute(null);
    expect([lightMinute('07:08:58'), lightMinute(null)]).toEqual([428, null]);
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
