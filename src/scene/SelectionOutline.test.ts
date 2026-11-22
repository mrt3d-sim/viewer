import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { OUTLINE_COLOR, OUTLINE_HIDDEN_COLOR, outlinedKeys } from './SelectionOutline';

describe('SelectionOutline', () => {
  it('uses the --color-queue-line token', () => {
    const css = readFileSync(resolve(__dirname, '../styles/tokens.css'), 'utf8');
    const token = /--color-queue-line:\s*(#[0-9a-fA-F]{6})/.exec(css)?.[1];
    expect(OUTLINE_COLOR.toLowerCase()).toBe(token?.toLowerCase());
  });

  it('draws occluded edges clearly dimmer than visible ones', () => {
    const lum = (hex: string) => [1, 3, 5].reduce((a, i) => a + parseInt(hex.slice(i, i + 2), 16), 0);
    expect(lum(OUTLINE_HIDDEN_COLOR)).toBeLessThan(lum(OUTLINE_COLOR) * 0.5);
  });

  it('outlines open and hovered targets once each', () => {
    const train = { kind: 'train', id: 'TS-01' } as const;
    expect(outlinedKeys({ open: [train], hovered: train })).toBe('train:TS-01');
    expect(outlinedKeys({ open: [], hovered: { kind: 'platform', track: 2 } })).toBe('platform:2');
  });
});
