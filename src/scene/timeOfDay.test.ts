import { describe, expect, it } from 'vitest';
import { minuteOf, NIGHT_DIM, skyAt, SUNRISE_MIN, SUNSET_MIN } from './timeOfDay';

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
