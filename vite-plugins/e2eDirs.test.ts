import { mkdirSync, mkdtempSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveE2eDir } from './e2eDirs.ts';

const ROOT = '/work/viewer';
const SCRATCH = '/private/tmp/agent/scratch/t13';
// Fake file system: every path exists, /tmp is a link to /private/tmp, and `links` adds more links.
function fakeRealpath(links: Record<string, string> = {}) {
  const all: Record<string, string> = { '/tmp': '/private/tmp', ...links };
  return (p: string): string => {
    for (const [from, to] of Object.entries(all)) {
      if (p === from) return to;
      if (p.startsWith(`${from}/`)) return to + p.slice(from.length);
    }
    return p;
  };
}
const build = (value: string | undefined, links?: Record<string, string>) =>
  resolveE2eDir('E2E_BUILD_DIR', value, 'dist', ROOT, fakeRealpath(links));
const output = (value: string | undefined, links?: Record<string, string>) =>
  resolveE2eDir('E2E_OUTPUT_DIR', value, './test-results/e2e', ROOT, fakeRealpath(links));

describe('resolveE2eDir', () => {
  it('uses the default when unset, empty or blank', () => {
    for (const value of [undefined, '', '   ', '\t']) {
      expect(build(value)).toBe(resolve(ROOT, 'dist'));
      expect(output(value)).toBe(resolve(ROOT, 'test-results/e2e'));
    }
  });

  it('accepts the in-repo names', () => {
    for (const value of ['dist', './dist', 'dist/', 'dist-t13', 'dist-run.2_a']) expect(build(value)).toBe(resolve(ROOT, value));
    for (const value of ['test-results/e2e', './test-results/e2e/', 'test-results/e2e-t13', 'test-results/e2e-a.b_c']) {
      expect(output(value)).toBe(resolve(ROOT, value));
    }
  });

  it('accepts a path two or more levels below /private/tmp or /tmp, such as a scratchpad', () => {
    for (const base of [`${SCRATCH}/build`, '/private/tmp/a/b', '/tmp/a/b', '/tmp/a/b/c']) {
      expect(build(base)).toBe(base);
      expect(output(base)).toBe(base);
    }
  });

  it.each([
    ['dist for output', 'dist'],
    ['test-results/e2e for build', 'test-results/e2e'],
  ])('keeps the two kinds apart: %s', (_n, value) => {
    expect(() => (value === 'dist' ? output(value) : build(value))).toThrow();
  });

  it.each([
    '../assets/dist',
    '../dashboard',
    '../platform/docs',
    '/Users/someone/Desktop',
    '/Users/someone',
    '/',
    'SRC',
    'src',
    '.claude',
    '.superpowers',
    'scripts',
    '.github',
    'test',
    'test-results',
    'test-results/',
    'test-results/../../assets',
    'test-results/../../assets/dist',
    '.',
    '..',
    ROOT,
    `${ROOT}/`,
    'src/..',
    '/work',
    '.git',
    '.git/hooks',
    'src/scene',
    'public',
    'public/mock',
    'docs',
    'docs/acceptance',
    'e2e',
    'e2e/out',
    'node_modules',
    'node_modules/.cache',
    'dist/sub',
    'dist-',
    'dist-a/b',
    'distx',
    'test-results/e2e/sub',
    'test-results/e2e-',
    'test-results/e2e-a/b',
    '/private',
    '/private/tmp',
    '/private/tmp/a',
    '/tmp',
    '/tmp/a',
    '/private/tmp/../x/y',
    '/private/tmpx/a/b',
    '/Users/someone/tmp/a/b',
  ])('rejects %s for both variables', (value) => {
    expect(() => build(value)).toThrow(/E2E_BUILD_DIR/);
    expect(() => output(value)).toThrow(/E2E_OUTPUT_DIR/);
  });

  it.each(['DIST', 'Dist', 'dist-T13'.replace('dist', 'DIST'), 'Dist-t13'])('requires exact case for build: %s', (value) => {
    expect(() => build(value)).toThrow(/E2E_BUILD_DIR/);
  });
  it.each(['TEST-RESULTS/e2e', 'Test-Results/e2e-x', 'test-results/E2E', 'test-results/E2E-x'])('requires exact case for output: %s', (value) => {
    expect(() => output(value)).toThrow(/E2E_OUTPUT_DIR/);
  });

  it('rejects a repo-local link that points somewhere else', () => {
    expect(() => build('dist-link', { [`${ROOT}/dist-link`]: '/work/assets/dist' })).toThrow(/E2E_BUILD_DIR/);
    expect(() => build('dist-link', { [`${ROOT}/dist-link`]: `${ROOT}/src` })).toThrow(/E2E_BUILD_DIR/);
    expect(() => output('test-results/e2e-link', { [`${ROOT}/test-results/e2e-link`]: '/Users/someone/Desktop' })).toThrow(/E2E_OUTPUT_DIR/);
  });

  it('rejects a scratchpad link that points into the repo or elsewhere', () => {
    expect(() => build(`${SCRATCH}/link`, { [`${SCRATCH}/link`]: `${ROOT}/src` })).toThrow(/E2E_BUILD_DIR/);
    expect(() => build(`${SCRATCH}/link/x`, { [`${SCRATCH}/link`]: '/work' })).toThrow(/E2E_BUILD_DIR/);
    expect(() => build(`${SCRATCH}/link/a/b`, { [`${SCRATCH}/link`]: '/Users/someone' })).toThrow(/E2E_BUILD_DIR/);
  });

  it('rejects the repo, its ancestor or its insides when the repo is itself under /tmp', () => {
    const root = '/tmp/ci/work/viewer';
    const call = (value: string) => resolveE2eDir('E2E_BUILD_DIR', value, 'dist', root, fakeRealpath());
    expect(call('dist')).toBe(resolve(root, 'dist'));
    for (const value of ['/tmp/ci/work', '/tmp/ci/work/viewer', '/tmp/ci/work/viewer/src', '/private/tmp/ci/work/viewer/x']) {
      expect(() => call(value)).toThrow(/E2E_BUILD_DIR/);
    }
    expect(call('/tmp/ci/other')).toBe('/tmp/ci/other');
  });

  it.each(['a"b', 'a$b', 'a`b', 'a\\b', 'a;b', 'a&b', 'a|b', 'a<b', 'a>b', 'a(b)', "a'b", 'a*b', 'a?b', 'a!b', 'a#b', 'a\nb'])(
    'rejects shell metacharacters in %j',
    (value) => {
      expect(() => build(`${SCRATCH}/${value}`)).toThrow(/E2E_BUILD_DIR/);
      expect(() => output(`${SCRATCH}/${value}`)).toThrow(/E2E_OUTPUT_DIR/);
    },
  );

  it('rejects an unknown variable name', () => {
    expect(() => resolveE2eDir('OTHER', 'dist', 'dist', ROOT, fakeRealpath())).toThrow(/OTHER/);
  });
});

describe('resolveE2eDir on the real file system', () => {
  const REPO = process.cwd();

  it('accepts both defaults for this checkout', () => {
    expect(resolveE2eDir('E2E_BUILD_DIR', undefined, 'dist', REPO)).toBe(resolve(REPO, 'dist'));
    expect(resolveE2eDir('E2E_OUTPUT_DIR', '', './test-results/e2e', REPO)).toBe(resolve(REPO, 'test-results/e2e'));
  });

  it('follows real symlinks created in a temp directory', () => {
    const base = mkdtempSync(join(tmpdir(), 'e2e-dirs-'));
    const repo = join(base, 'repo');
    mkdirSync(join(repo, 'src'), { recursive: true });
    mkdirSync(join(base, 'other'));
    symlinkSync(join(base, 'other'), join(repo, 'dist-out'));
    symlinkSync(join(repo, 'src'), join(base, 'into-src'));
    expect(resolveE2eDir('E2E_BUILD_DIR', 'dist', 'dist', repo)).toBe(join(repo, 'dist'));
    expect(() => resolveE2eDir('E2E_BUILD_DIR', 'dist-out', 'dist', repo)).toThrow(/E2E_BUILD_DIR/);
    expect(() => resolveE2eDir('E2E_BUILD_DIR', join(base, 'into-src'), 'dist', repo)).toThrow(/E2E_BUILD_DIR/);
    expect(() => resolveE2eDir('E2E_BUILD_DIR', join(base, 'into-src/x'), 'dist', repo)).toThrow(/E2E_BUILD_DIR/);
  });
});
