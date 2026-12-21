import { existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import type { Plugin } from 'vite';
import { packStation } from './packStation.ts';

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

function createMiddleware(root: string, base: string) {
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

/** Serves the packed station (packStation) under `base` in development and preview, and writes it into a build. */
export function stationAssets({ dir, base }: Options): Plugin {
  const src = resolve(dir);
  let cache = '';
  let out = '';
  let building = false;
  return {
    name: 'station-assets',
    configResolved(config) {
      building = config.command === 'build';
      cache = join(config.cacheDir, 'station');
      out = join(resolve(config.root, config.build.outDir), 'assets');
    },
    configureServer(server) {
      rmSync(cache, { recursive: true, force: true });
      if (existsSync(src)) packStation(src, cache);
      server.middlewares.use(createMiddleware(cache, base));
    },
    // Not the files Vite's own preview serves: for a station that is not there it would send the page.
    configurePreviewServer(server) {
      server.middlewares.use(createMiddleware(out, base));
    },
    // Also runs when a development server or Vitest closes; only `vite build` owns the output directory.
    closeBundle() {
      if (!building) return;
      if (!existsSync(src)) {
        console.warn(`[station-assets] ${src} not found, skipping copy into the build`);
        return;
      }
      packStation(src, out);
    },
  };
}
