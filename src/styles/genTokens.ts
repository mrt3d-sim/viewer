/** The tokens.css colours the 3D layer needs as values (it cannot read CSS custom properties). */
const NAMES = [
  'bg',
  'grid',
  'text',
  'accent',
  'ok-signal',
  'warn-signal',
  'crit-signal',
  'info-signal',
  'ok-text',
  'warn-text',
  'crit-text',
  'info-text',
] as const;

const BLOCKS = {
  light: ':root[data-theme="light"] {',
  dark: ':root[data-theme="dark"] {',
} as const;

function block(css: string, theme: keyof typeof BLOCKS): string {
  const start = css.indexOf(BLOCKS[theme]);
  if (start < 0) throw new Error(`tokens.css: no ${theme} block`);
  return css.slice(start, css.indexOf('}', start));
}

function values(css: string, theme: keyof typeof BLOCKS): string {
  const body = block(css, theme);
  return NAMES.map((name) => {
    const m = new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6});`).exec(body);
    if (!m) throw new Error(`tokens.css: no ${theme} --${name}`);
    return `    '${name}': '${m[1]!.toUpperCase()}',`;
  }).join('\n');
}

/** Source of src/styles/tokens.ts; sync-upstream writes it and tokens.test.ts fails when the file drifts. */
export function generateTokensTs(css: string): string {
  return `// Generated from tokens.css by scripts/sync-upstream.ts; do not edit.
export const TOKENS = {
  light: {
${values(css, 'light')}
  },
  dark: {
${values(css, 'dark')}
  },
} as const;
`;
}
