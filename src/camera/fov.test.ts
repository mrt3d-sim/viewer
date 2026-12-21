import { describe, expect, it } from 'vitest';
import { fovFor } from './fov';

const horizontal = (width: number, height: number): number =>
  Math.tan((fovFor(width, height) * Math.PI) / 360) * (width / height);

describe('fovFor', () => {
  it.each([
    [1280, 800],
    [1440, 900],
    [1920, 1080],
    [2560, 900],
  ])('is exactly 50 at %ix%i', (width, height) => {
    expect(fovFor(width, height)).toBe(50);
  });

  it('is 86 at 720x900, as probed', () => {
    expect(fovFor(720, 900)).toBeCloseTo(86, 1);
  });

  it.each([
    [720, 780],
    [720, 900],
    [960, 1000],
  ])('shows at %ix%i what 1280x800 shows from side to side', (width, height) => {
    expect(horizontal(width, height)).toBeCloseTo(horizontal(1280, 800), 10);
  });

  it('widens as the aspect narrows', () => {
    const fovs = [1280, 1100, 900, 720].map((width) => fovFor(width, 800));
    expect([...fovs].sort((a, b) => a - b)).toEqual(fovs);
    expect(new Set(fovs).size).toBe(fovs.length);
  });

  it.each([
    [390, 844],
    [360, 740],
    [768, 1024],
  ])('is 60 on an upright phone or tablet, %ix%i', (width, height) => {
    expect(fovFor(width, height)).toBe(60);
  });

  it('stays a usable angle for a sliver or an unmeasured canvas', () => {
    expect(fovFor(200, 900)).toBe(60);
    expect(fovFor(0, 0)).toBe(50);
  });
});
