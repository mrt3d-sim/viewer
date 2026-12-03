import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TOKENS } from './tokens';

const css = readFileSync('src/styles/tokens.css', 'utf8');

describe('3D colour tokens (V8)', () => {
  it.each(Object.entries(TOKENS))('%s matches tokens.css', (name, hex) => {
    const m = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6});`).exec(css);
    expect(m, `--${name} in tokens.css`).not.toBeNull();
    expect(hex.toLowerCase()).toBe(m![1]!.toLowerCase());
  });
});
