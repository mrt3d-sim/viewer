import { describe, expect, it } from 'vitest';
import { targetKey } from './selection';

describe('targetKey', () => {
  it('keys each target kind', () => {
    expect(targetKey({ kind: 'train', id: 'TS-01' })).toBe('train:TS-01');
    expect(targetKey({ kind: 'platform', track: 1 })).toBe('platform:1');
    expect(targetKey({ kind: 'facility', id: 'ESC-P2' })).toBe('facility:ESC-P2');
  });
});
