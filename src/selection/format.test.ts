import { describe, expect, it } from 'vitest';
import { EMPTY, formatDuration, formatHm, formatPercent } from './format';

describe('format (dashboard parity)', () => {
  it('formatDuration', () => {
    expect(formatDuration(300)).toBe('5:00');
    expect(formatDuration(65)).toBe('1:05');
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(null)).toBe('—');
  });

  it('formatPercent', () => {
    expect(formatPercent(0.68)).toBe('68 %');
    expect(formatPercent(0.625)).toBe('63 %');
    expect(formatPercent(0)).toBe('0 %');
  });

  it('EMPTY is an em dash', () => {
    expect(EMPTY).toBe('—');
  });

  it('formatHm: dot in ID, colon in EN, from text or seconds', () => {
    expect(formatHm('07:08:58', 'id')).toBe('07.08');
    expect(formatHm('07:08', 'en')).toBe('07:08');
    expect(formatHm(25 * 3600 + 60, 'id')).toBe('01.01');
    expect(formatHm('07:08:58', 'id', true)).toBe('07.08.58');
  });
});
