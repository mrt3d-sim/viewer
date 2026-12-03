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

function getHandler(plugin: Plugin): Handler {
  let handler: Handler | undefined;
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
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'station-assets-'));
  mkdirSync(join(dir, 'models'));
  writeFileSync(join(dir, 'manifest.json'), '{"ok":true}');
  writeFileSync(join(dir, 'models', 'a.glb'), 'glb');
  writeFileSync(join(dir, 'models', 'a.ktx2'), 'ktx');
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('stationAssets', () => {
  it('serves manifest.json as json', () => {
    const { res, next } = run(getHandler(stationAssets({ dir, base: '/assets' })), '/assets/manifest.json');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('application/json');
    expect(String(res.body)).toBe('{"ok":true}');
    expect(next).not.toHaveBeenCalled();
  });

  it('serves glb and ktx2 with their media types', () => {
    const h = getHandler(stationAssets({ dir, base: '/assets' }));
    expect(run(h, '/assets/models/a.glb').res.headers['content-type']).toBe('model/gltf-binary');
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

  it('closeBundle copies the dir into dist/assets and skips when absent', () => {
    const out = mkdtempSync(join(tmpdir(), 'station-out-'));
    const p = stationAssets({ dir, base: '/assets' });
    (p.configResolved as (c: unknown) => void)({ command: 'build', root: out, build: { outDir: 'dist' } });
    (p.closeBundle as () => void)();
    expect(existsSync(join(out, 'dist', 'assets', 'manifest.json'))).toBe(true);

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const missing = stationAssets({ dir: join(dir, 'absent'), base: '/assets' });
    (missing.configResolved as (c: unknown) => void)({ command: 'build', root: out, build: { outDir: 'dist2' } });
    (missing.closeBundle as () => void)();
    expect(existsSync(join(out, 'dist2', 'assets'))).toBe(false);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
    rmSync(out, { recursive: true, force: true });
  });

  it('closeBundle writes nothing when a development server, a preview or Vitest closes', () => {
    const out = mkdtempSync(join(tmpdir(), 'station-serve-'));
    const p = stationAssets({ dir, base: '/assets' });
    (p.configResolved as (c: unknown) => void)({ command: 'serve', root: out, build: { outDir: 'dist' } });
    (p.closeBundle as () => void)();
    expect(existsSync(join(out, 'dist'))).toBe(false);
    rmSync(out, { recursive: true, force: true });
  });
});
