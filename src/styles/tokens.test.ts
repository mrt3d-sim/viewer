import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { generateTokensTs } from './genTokens';
import { TOKENS } from './tokens';

const css = readFileSync('src/styles/tokens.css', 'utf8');

describe('generated 3D colour tokens', () => {
  it('tokens.ts is what the generator makes from the synced tokens.css (run pnpm sync:upstream)', () => {
    expect(readFileSync('src/styles/tokens.ts', 'utf8')).toBe(generateTokensTs(css));
  });

  it('carries the light and dark values the scene uses', () => {
    expect(TOKENS.light.bg).toBe('#F2F4F3');
    expect(TOKENS.light.accent).toBe('#086A71');
    expect(TOKENS.light.text).toBe('#161C1B');
    expect(TOKENS.dark.bg).toBe('#101514');
  });

  it('fails loudly when a token is missing', () => {
    expect(() => generateTokensTs(css.replace('--accent: #086A71;', ''))).toThrow(/light --accent/);
  });
});
