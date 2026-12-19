import { describe, expect, it } from 'vitest';
import { ToneMappingMode } from 'postprocessing';
import { OUTLINE_COLOR, OUTLINE_HIDDEN_COLOR, outlinedKeys, toneMappingFor } from './SelectionOutline';

describe('SelectionOutline', () => {
  it('draws occluded edges clearly dimmer than visible ones', () => {
    const lum = (hex: string) => [1, 3, 5].reduce((a, i) => a + parseInt(hex.slice(i, i + 2), 16), 0);
    expect(lum(OUTLINE_HIDDEN_COLOR)).toBeLessThan(lum(OUTLINE_COLOR) * 0.5);
  });

  it('outlines open and hovered targets once each', () => {
    const train = { kind: 'train', id: 'TS-01' } as const;
    expect(outlinedKeys({ open: [train], hovered: train })).toBe('train:TS-01');
    expect(outlinedKeys({ open: [], hovered: { kind: 'platform', track: 2 } })).toBe('platform:2');
  });

  it('maps tones with Khronos Neutral in light and ACES in dark (decision 161)', () => {
    expect(toneMappingFor('light')).toBe(ToneMappingMode.NEUTRAL);
    expect(toneMappingFor('dark')).toBe(ToneMappingMode.ACES_FILMIC);
  });
});
