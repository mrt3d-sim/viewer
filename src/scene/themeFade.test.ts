import { describe, expect, it } from 'vitest';
import { easeStandard, fadeTheme, themeMix, THEME_FADE_MS } from './themeFade';

describe('easeStandard', () => {
  it('runs 0 → 1, fast first like cubic-bezier(0.2, 0, 0, 1)', () => {
    expect(easeStandard(0)).toBe(0);
    expect(easeStandard(1)).toBe(1);
    expect(easeStandard(0.5)).toBeGreaterThan(0.75);
    expect(easeStandard(0.25)).toBeLessThan(easeStandard(0.5));
  });
});

describe('themeMix (decision 144)', () => {
  it('jumps on first paint, fades a change over 200 ms, jumps when not animated', () => {
    fadeTheme('dark', true, 1000);
    expect(themeMix(1000)).toBe(1);
    fadeTheme('light', true, 2000);
    expect(themeMix(2000)).toBe(1);
    const mid = themeMix(2000 + THEME_FADE_MS / 2);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    expect(themeMix(2000 + THEME_FADE_MS)).toBe(0);
    fadeTheme('dark', false, 3000);
    expect(themeMix(3000)).toBe(1);
  });

  it('a change mid-fade starts from where the colour is', () => {
    fadeTheme('light', false, 0);
    fadeTheme('dark', true, 100);
    const at = themeMix(150);
    fadeTheme('light', true, 150);
    expect(themeMix(150)).toBeCloseTo(at, 6);
  });
});
