import { cpSync, existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import type { Plugin } from 'vite';

interface Options {
  dir: string;
  base: string;
}

const TYPES: Record<string, string> = {
  '.json': 'application/json',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.ktx2': 'image/ktx2',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.lottie': 'application/zip',
  '.wasm': 'application/wasm',
  '.bin': 'application/octet-stream',
};

interface Req {
  url?: string;
}
interface Res {
  statusCode: number;
  setHeader(name: string, value: string): unknown;
  end(body?: Buffer | string): unknown;
}
type Next = () => void;

function createMiddleware({ dir, base }: Options) {
  const root = resolve(dir);
  const prefix = `${base.replace(/\/+$/, '')}/`;
  return (req: Req, res: Res, next: Next): void => {
    const url = (req.url ?? '').split('?')[0] ?? '';
    if (!url.startsWith(prefix)) return next();
    let rel: string;
    try {
      rel = decodeURIComponent(url.slice(prefix.length));
    } catch {
      res.statusCode = 404;
      return void res.end('not found');
    }
    const file = resolve(root, rel);
    if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) {
      res.statusCode = 404;
      return void res.end('not found');
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream');
    res.end(readFileSync(file));
  };
}

export function stationAssets(options: Options): Plugin {
  const middleware = createMiddleware(options);
  let outDir: string | null = null;
  return {
    name: 'station-assets',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
    configResolved(config) {
      outDir = config.command === 'build' ? resolve(config.root, config.build.outDir) : null;
    },
    // Also runs when a development server or Vitest closes; only `vite build` owns the output directory.
    closeBundle() {
      if (outDir === null) return;
      const src = resolve(options.dir);
      if (!existsSync(src)) {
        console.warn(`[station-assets] ${src} not found, skipping copy into the build`);
        return;
      }
      cpSync(src, join(outDir, 'assets'), { recursive: true });
    },
  };
}
