import { realpathSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';

// The webServer command quotes the path in double quotes, so only characters that stay literal there are allowed.
const SAFE_PATH = /^[A-Za-z0-9_@%+=:,./ ~-]+$/;
const NAME = '[A-Za-z0-9._-]+';
const IN_REPO = {
  E2E_BUILD_DIR: new RegExp(`^dist(-${NAME})?$`),
  E2E_OUTPUT_DIR: new RegExp(`^test-results/e2e(-${NAME})?$`),
} as const;
const OUTSIDE_MIN_DEPTH = 2;

type Realpath = (path: string) => string;

function realpathOfLongestPrefix(path: string, realpath: Realpath): string {
  const rest: string[] = [];
  let head = path;
  for (;;) {
    try {
      return resolve(realpath(head), ...rest);
    } catch {
      const parent = dirname(head);
      if (parent === head) return path;
      rest.unshift(head.slice(parent.length).replace(/^[\\/]+/, ''));
      head = parent;
    }
  }
}

const isOutside = (rel: string): boolean => rel === '..' || rel.startsWith(`..${sep}`) || resolve(rel) === rel;

/**
 * Playwright and Vite empty these directories, so only paths this run can own are accepted:
 * inside the repo `dist`, `dist-<name>` (build) and `test-results/e2e`, `test-results/e2e-<name>` (output),
 * or a path at least two levels below /tmp. A blank value means the default. `..` and symlinks are resolved first.
 */
export function resolveE2eDir(
  name: string,
  value: string | undefined,
  fallback: string,
  root: string,
  realpath: Realpath = realpathSync,
): string {
  if (name !== 'E2E_BUILD_DIR' && name !== 'E2E_OUTPUT_DIR') throw new Error(`${name} is not an e2e directory variable`);
  const raw = value === undefined || value.trim() === '' ? fallback : value;
  const refuse = (why: string): never => {
    throw new Error(`${name}=${JSON.stringify(raw)} is refused: ${why}`);
  };
  if (!SAFE_PATH.test(raw)) refuse('it contains characters that are not allowed in a run directory');

  const dir = resolve(root, raw);
  const realRoot = realpathOfLongestPrefix(resolve(root), realpath);
  const real = realpathOfLongestPrefix(dir, realpath);
  const fromRoot = relative(realRoot, real);

  if (!isOutside(fromRoot)) {
    if (fromRoot === '' || !IN_REPO[name].test(fromRoot.split(sep).join('/'))) {
      refuse(`inside the repo only ${name === 'E2E_BUILD_DIR' ? '`dist` or `dist-<name>`' : '`test-results/e2e` or `test-results/e2e-<name>`'} are allowed`);
    }
    return dir;
  }
  // The lexical path must also name an allowed folder, so a link cannot make another name pass.
  if (relative(resolve(root), dir) !== '' && !isOutside(relative(resolve(root), dir))) {
    refuse('the path inside the repo links outside it');
  }
  const tmp = realpathOfLongestPrefix('/tmp', realpath);
  const fromTmp = relative(tmp, real);
  if (isOutside(fromTmp) || fromTmp.split(sep).length < OUTSIDE_MIN_DEPTH) {
    refuse(`outside the repo only paths at least ${OUTSIDE_MIN_DEPTH} levels below ${tmp} are allowed`);
  }
  if (!isOutside(relative(real, realRoot))) refuse('it is the repo or an ancestor of it');
  return dir;
}
