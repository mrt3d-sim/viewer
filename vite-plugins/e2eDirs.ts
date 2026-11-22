import { relative, resolve, sep } from 'node:path';

// The webServer command quotes the path in double quotes, so only characters that stay literal there are allowed.
const SAFE_PATH = /^[A-Za-z0-9_@%+=:,./ ~-]+$/;
const PROTECTED = ['.git', 'src', 'public', 'docs', 'e2e', 'node_modules'];

/**
 * Playwright and Vite empty these directories, so a blank value falls back to the default and anything that
 * could hold tracked or shared files is refused before a run starts.
 */
export function resolveE2eDir(name: string, value: string | undefined, fallback: string, root: string): string {
  const raw = value === undefined || value.trim() === '' ? fallback : value;
  if (!SAFE_PATH.test(raw)) throw new Error(`${name} contains characters that are not allowed in a run directory: ${JSON.stringify(raw)}`);
  const dir = resolve(root, raw);
  const fromRoot = relative(resolve(root), dir);
  const refuse = (why: string): never => {
    throw new Error(`${name}=${raw} resolves to ${dir}, which is ${why}; use a fresh path outside the repo`);
  };
  if (fromRoot === '') refuse('the repo root');
  if (fromRoot === '..' || fromRoot.startsWith(`..${sep}`)) {
    const up = relative(dir, resolve(root));
    if (up !== '..' && !up.startsWith(`..${sep}`)) refuse('an ancestor of the repo root');
    return dir;
  }
  if (fromRoot === 'test-results') refuse('test-results itself');
  const top = fromRoot.split(sep)[0]!;
  if (PROTECTED.includes(top)) refuse(`inside ${top}`);
  return dir;
}
