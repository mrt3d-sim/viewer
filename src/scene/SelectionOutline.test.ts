import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { OUTLINE_COLOR } from './SelectionOutline';

describe('SelectionOutline', () => {
  it('uses the --color-queue-line token', () => {
    const css = readFileSync(resolve(__dirname, '../styles/tokens.css'), 'utf8');
    const token = /--color-queue-line:\s*(#[0-9a-fA-F]{6})/.exec(css)?.[1];
    expect(OUTLINE_COLOR.toLowerCase()).toBe(token?.toLowerCase());
  });
});
