import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveE2eDir } from './e2eDirs.ts';

const ROOT = '/work/viewer';
const SCRATCH = '/private/tmp/claude-502/scratch/t13/build';
const build = (value: string | undefined) => resolveE2eDir('E2E_BUILD_DIR', value, 'dist', ROOT);
const output = (value: string | undefined) => resolveE2eDir('E2E_OUTPUT_DIR', value, './test-results/e2e', ROOT);

describe('resolveE2eDir', () => {
  it('uses the default when unset, empty or blank', () => {
    for (const value of [undefined, '', '   ', '\t']) {
      expect(build(value)).toBe(resolve(ROOT, 'dist'));
      expect(output(value)).toBe(resolve(ROOT, 'test-results/e2e'));
    }
  });

  it('accepts a fresh path outside the repo and one under the default folders', () => {
    expect(build(SCRATCH)).toBe(SCRATCH);
    expect(output(`${SCRATCH}/out`)).toBe(`${SCRATCH}/out`);
    expect(output('test-results/run-2')).toBe(resolve(ROOT, 'test-results/run-2'));
    expect(build('dist')).toBe(resolve(ROOT, 'dist'));
  });

  it.each([
    ['the repo root', '.'],
    ['the repo root, absolute', ROOT],
    ['the repo root with a slash', `${ROOT}/`],
    ['the repo root through a subfolder', 'src/..'],
    ['an ancestor', '..'],
    ['the parent folder', '/work'],
    ['the filesystem root', '/'],
    ['test-results itself', 'test-results'],
    ['test-results itself, dotted', './test-results/'],
    ['.git', '.git'],
    ['inside .git', '.git/hooks'],
    ['src', 'src'],
    ['inside src', 'src/scene'],
    ['public', 'public'],
    ['inside public', 'public/mock'],
    ['docs', 'docs'],
    ['inside docs', 'docs/acceptance'],
    ['e2e', 'e2e'],
    ['inside e2e', 'e2e/out'],
    ['node_modules', 'node_modules'],
    ['inside node_modules', 'node_modules/.cache'],
  ])('rejects %s', (_name, value) => {
    expect(() => build(value)).toThrow(/E2E_BUILD_DIR/);
    expect(() => output(value)).toThrow(/E2E_OUTPUT_DIR/);
  });

  it.each(['a"b', 'a$b', 'a`b', 'a\\b', 'a;b', 'a&b', 'a|b', 'a<b', 'a>b', 'a(b)', "a'b", 'a*b', 'a?b', 'a!b', 'a#b', 'a\nb'])(
    'rejects shell metacharacters in %j',
    (value) => {
      expect(() => build(`${SCRATCH}/${value}`)).toThrow(/E2E_BUILD_DIR/);
    },
  );
});
