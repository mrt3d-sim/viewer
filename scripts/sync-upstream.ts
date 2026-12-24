import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateTokensTs } from '../src/styles/genTokens.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = [
  {
    from: resolve(root, '../platform/contracts/fixtures/bhi-weekday-am-peak.ndjson'),
    to: resolve(root, 'public/mock/bhi-weekday-am-peak.ndjson'),
  },
  { from: resolve(root, '../platform/design/tokens.css'), to: resolve(root, 'src/styles/tokens.css') },
  { from: resolve(root, '../platform/design/a11y.css'), to: resolve(root, 'src/styles/a11y.css') },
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

const SPLASH_LOCAL = { light: resolve(root, 'public/splash-light.lottie'), dark: resolve(root, 'public/splash-dark.lottie') };
const SPLASH_MANIFEST = resolve(root, '../assets/dist/manifest.json');
const SPLASH_MAX_BYTES = 300_000;
const localMarkers = JSON.parse(readFileSync(resolve(root, 'src/splash/splash-markers.json'), 'utf8')) as {
  markers: unknown;
  reducedMotionFrame: unknown;
};

function checkSize(local: string, bytes?: number): void {
  const size = statSync(local).size;
  if (bytes !== undefined && size !== bytes) fail(`${local} is ${size} B, manifest says ${bytes} B`);
  if (size > SPLASH_MAX_BYTES) fail(`${local} is ${size} B, over the ${SPLASH_MAX_BYTES} B cap (NFR-11)`);
}

function syncSplash(): void {
  if (!existsSync(SPLASH_MANIFEST)) {
    console.log(`sync-upstream: ../assets absent, skipping splash sync: ${SPLASH_MANIFEST}`);
    if (!check) return;
    for (const local of Object.values(SPLASH_LOCAL)) {
      if (!existsSync(local)) fail(`missing local copy: ${local}`);
      else checkSize(local);
    }
    return;
  }
  const manifest = JSON.parse(readFileSync(SPLASH_MANIFEST, 'utf8')) as {
    splash: { path: string; bytes: number; dark: { path: string; bytes: number }; markers: unknown; reducedMotionFrame: unknown };
  };
  const { splash } = manifest;
  if (check) {
    if (JSON.stringify(splash.markers) !== JSON.stringify(localMarkers.markers)) {
      fail('manifest splash.markers differ from src/splash/splash-markers.json');
    }
    if (splash.reducedMotionFrame !== localMarkers.reducedMotionFrame) {
      fail('manifest splash.reducedMotionFrame differs from src/splash/splash-markers.json');
    }
  }
  for (const [theme, entry] of [
    ['light', splash],
    ['dark', splash.dark],
  ] as const) {
    const from = resolve(dirname(SPLASH_MANIFEST), entry.path);
    const local = SPLASH_LOCAL[theme];
    if (!existsSync(from)) {
      fail(`splash file absent: ${from}`);
      continue;
    }
    if (readFileSync(from).subarray(0, 24).toString('utf8').startsWith('version https://git-lfs')) {
      fail(`${from} is a Git LFS pointer; run \`git lfs pull\` in ../assets`);
      continue;
    }
    if (!check) {
      copyFileSync(from, local);
      console.log(`sync-upstream: copied ${from} -> ${local}`);
      continue;
    }
    if (!existsSync(local)) {
      fail(`missing local copy: ${local}`);
      continue;
    }
    if (sha256(from) !== sha256(local)) fail(`drift (sha256 mismatch): ${local}; run pnpm sync:upstream`);
    checkSize(local, entry.bytes);
  }
}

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
syncSplash();
syncTokensTs();
process.exit(failed ? 1 : 0);
