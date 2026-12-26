import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateTokensTs } from '../src/styles/genTokens.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = [
  ...['ndjson', 'history.json'].map((ending) => ({
    from: resolve(root, `../platform/contracts/fixtures/bhi-weekday-am-peak.${ending}`),
    to: resolve(root, `public/mock/bhi-weekday-am-peak.${ending}`),
  })),
  { from: resolve(root, '../platform/design/tokens.css'), to: resolve(root, 'src/styles/tokens.css') },
  { from: resolve(root, '../platform/design/a11y.css'), to: resolve(root, 'src/styles/a11y.css') },
  { from: resolve(root, '../platform/design/a11y.js'), to: resolve(root, 'src/a11y/a11y.js') },
  { from: resolve(root, '../platform/reference/stations.json'), to: resolve(root, 'src/data/stations.json') },
  ...(['light', 'dark'] as const).map((theme) => ({
    from: resolve(root, `../assets/dist/brand/logo-${theme}.png`),
    to: resolve(root, `src/assets/brand/logo-${theme}.png`),
  })),
];
const check = process.argv.includes('--check');

const sha256 = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex');

let failed = false;
const fail = (msg: string) => {
  console.error(`sync-upstream: ${msg}`);
  failed = true;
};

const TOKENS_CSS = resolve(root, 'src/styles/tokens.css');
const TOKENS_TS = resolve(root, 'src/styles/tokens.ts');

/** tokens.ts is generated from the local tokens.css copy, so it is checked even without ../platform. */
function syncTokensTs(): void {
  const expected = generateTokensTs(readFileSync(TOKENS_CSS, 'utf8'));
  if (!check) {
    writeFileSync(TOKENS_TS, expected);
    console.log(`sync-upstream: generated ${TOKENS_TS}`);
  } else if (!existsSync(TOKENS_TS) || readFileSync(TOKENS_TS, 'utf8') !== expected) {
    fail(`drift: ${TOKENS_TS} differs from tokens.css; run pnpm sync:upstream`);
  }
}
for (const { from, to } of FILES) {
  if (!existsSync(from)) {
    console.log(`sync-upstream: sibling file absent, skipping: ${from}`);
    continue;
  }
  if (check) {
    if (!existsSync(to)) {
      console.error(`sync-upstream: missing local copy: ${to}`);
      failed = true;
    } else if (sha256(from) !== sha256(to)) {
      console.error(`sync-upstream: drift (sha256 mismatch): ${to}; run pnpm sync:upstream`);
      failed = true;
    }
    continue;
  }
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to);
  console.log(`sync-upstream: copied ${from} -> ${to}`);
}
syncTokensTs();
process.exit(failed ? 1 : 0);
