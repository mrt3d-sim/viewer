import { cpSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');

function packageDir(name: string): string {
  return join(root, 'node_modules', name);
}

function copy(files: string[], fromDir: string, toDir: string): void {
  mkdirSync(toDir, { recursive: true });
  for (const f of files) {
    const from = join(fromDir, f);
    if (!existsSync(from)) throw new Error(`decoder file missing: ${from}`);
    cpSync(from, join(toDir, f));
  }
}

copy(
  ['basis_transcoder.js', 'basis_transcoder.wasm'],
  join(packageDir('three'), 'examples', 'jsm', 'libs', 'basis'),
  join(root, 'public', 'basis'),
);

copy(['dotlottie-player.wasm'], join(packageDir('@lottiefiles/dotlottie-web'), 'dist'), join(root, 'public', 'dotlottie'));
