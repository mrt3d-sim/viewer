import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { stationAssets } from './stationAssets';

type Next = () => void;
type Handler = (req: { url?: string }, res: FakeRes, next: Next) => void;

interface FakeRes {
  statusCode: number;
  headers: Record<string, string>;
  body: Buffer | string | undefined;
  setHeader(k: string, v: string): void;
  end(b?: Buffer | string): void;
}

function fakeRes(): FakeRes {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    setHeader(k, v) {
      this.headers[k.toLowerCase()] = v;
    },
    end(b) {
      this.body = b;
    },
  };
}

function resolved(plugin: Plugin, root: string, command: 'build' | 'serve', outDir = 'dist'): void {
  (plugin.configResolved as (c: unknown) => void)({ command, root, cacheDir: join(root, 'cache'), build: { outDir } });
}

function getHandler(plugin: Plugin): Handler {
  let handler: Handler | undefined;
  resolved(plugin, work, 'serve');
  const server = { middlewares: { use: (h: Handler) => (handler = h) } };
  (plugin.configureServer as (s: unknown) => void)(server);
  if (!handler) throw new Error('no middleware');
  return handler;
}

function run(handler: Handler, url: string) {
  const res = fakeRes();
  const next = vi.fn();
  handler({ url }, res, next);
  return { res, next };
}

let dir: string;
let work: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'station-assets-'));
  work = mkdtempSync(join(tmpdir(), 'station-work-'));
  mkdirSync(join(dir, 'models'));
  writeFileSync(join(dir, 'manifest.json'), '{"assets":[{"kind":"prop","lods":[{"level":0,"path":"models/a.glb","bytes":3}]}]}');
  writeFileSync(join(dir, 'models', 'a.glb'), 'glb');
  writeFileSync(join(dir, 'models', 'a.ktx2'), 'ktx');
});
afterAll(() => {
  for (const d of [dir, work]) rmSync(d, { recursive: true, force: true });
});

/** sha256 of 'glb'. */
const GLB = 'h/a.8bc31540bd.glb';

describe('stationAssets', () => {
  it('serves manifest.json as json', () => {
    const { res, next } = run(getHandler(stationAssets({ dir, base: '/assets' })), '/assets/manifest.json');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('application/json');
    expect(JSON.parse(String(res.body))).toEqual({ assets: [{ kind: 'prop', lods: [{ level: 0, path: GLB, bytes: 3 }] }] });
    expect(next).not.toHaveBeenCalled();
  });

  it('serves glb and ktx2 with their media types', () => {
    const h = getHandler(stationAssets({ dir, base: '/assets' }));
    expect(run(h, `/assets/${GLB}`).res.headers['content-type']).toBe('model/gltf-binary');
    expect(run(h, '/assets/models/a.ktx2').res.headers['content-type']).toBe('image/ktx2');
  });

  it('rejects path traversal with 404', () => {
    const h = getHandler(stationAssets({ dir, base: '/assets' }));
    const { res } = run(h, '/assets/../package.json');
    expect(res.statusCode).toBe(404);
    expect(run(h, '/assets/%2e%2e/package.json').res.statusCode).toBe(404);
  });

  it('returns 404 for a missing file under the base', () => {
    expect(run(getHandler(stationAssets({ dir, base: '/assets' })), '/assets/nope.bin').res.statusCode).toBe(404);
  });

  it('passes through urls outside the base', () => {
    const { next, res } = run(getHandler(stationAssets({ dir, base: '/assets' })), '/app/index.js');
    expect(next).toHaveBeenCalledOnce();
    expect(res.body).toBeUndefined();
  });

  it('closeBundle packs the dir into dist/assets and skips when absent', () => {
    const out = mkdtempSync(join(tmpdir(), 'station-out-'));
    const p = stationAssets({ dir, base: '/assets' });
    resolved(p, out, 'build');
    (p.closeBundle as () => void)();
    expect(existsSync(join(out, 'dist', 'assets', 'manifest.json'))).toBe(true);
    expect(existsSync(join(out, 'dist', 'assets', GLB))).toBe(true);
    expect(existsSync(join(out, 'dist', 'assets', 'models', 'a.glb')), 'only the hashed copy').toBe(false);

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const missing = stationAssets({ dir: join(dir, 'absent'), base: '/assets' });
    resolved(missing, out, 'build', 'dist2');
    (missing.closeBundle as () => void)();
    expect(existsSync(join(out, 'dist2', 'assets'))).toBe(false);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
    rmSync(out, { recursive: true, force: true });
  });

  it('closeBundle writes nothing when a development server, a preview or Vitest closes', () => {
    const out = mkdtempSync(join(tmpdir(), 'station-serve-'));
    const p = stationAssets({ dir, base: '/assets' });
    resolved(p, out, 'serve');
    (p.closeBundle as () => void)();
    expect(existsSync(join(out, 'dist'))).toBe(false);
    rmSync(out, { recursive: true, force: true });
  });
});
