import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadManifest, parseManifest } from './manifest';

const distManifest = resolve(process.cwd(), '../assets/dist/manifest.json');

function lod0(id: string, kind: string, path: string, bytes: number) {
  return { id, kind, lods: [{ level: 0, path, bytes }, { level: 1, path: path.replace('lod0', 'lod1'), bytes: 1 }] };
}

const trimmed = {
  schemaVersion: 1,
  payloadBytes: 999,
  assets: [
    { id: 'shell', kind: 'shell', lods: [{ level: 0, path: 'shell.glb', bytes: 100 }] },
    { id: 'signage', kind: 'signage', lods: [{ level: 0, path: 'signage.glb', bytes: 10 }] },
    lod0('escalator', 'prop', 'props/escalator.lod0.glb', 1),
    lod0('psd-panel', 'prop', 'props/psd-panel.lod0.glb', 2),
    lod0('ticket-gate', 'prop', 'props/ticket-gate.lod0.glb', 3),
    lod0('ratangga-head', 'prop', 'props/ratangga-head.lod0.glb', 4),
    lod0('ratangga-middle', 'prop', 'props/ratangga-middle.lod0.glb', 5),
    lod0('bench', 'prop', 'props/bench.lod0.glb', 6),
    lod0('sign-frame', 'prop', 'props/sign-frame.lod0.glb', 7),
    lod0('escalator-concourse', 'prop', 'props/escalator-concourse.lod0.glb', 8),
    lod0('lift', 'prop', 'props/lift.lod0.glb', 9),
    lod0('entrance-stub', 'prop', 'props/entrance-stub.lod0.glb', 10),
    lod0('tvm', 'prop', 'props/tvm.lod0.glb', 11),
    lod0('service-booth', 'prop', 'props/service-booth.lod0.glb', 12),
    lod0('waste-bin', 'prop', 'props/waste-bin.lod0.glb', 13),
    lod0('planter', 'prop', 'props/planter.lod0.glb', 14),
    lod0('extinguisher-cabinet', 'prop', 'props/extinguisher-cabinet.lod0.glb', 15),
    ...['crowd-office', 'crowd-hijab', 'crowd-student', 'crowd-elder'].map((id) => ({
      id,
      kind: 'prop',
      lods: [0, 1, 2].map((level) => ({ level, path: `props/${id}.lod${level}.glb`, bytes: 100 + level })),
    })),
  ],
};

describe('parseManifest', () => {
  it.skipIf(!existsSync(distManifest))('parses the assets dist manifest', () => {
    const m = parseManifest(JSON.parse(readFileSync(distManifest, 'utf8')));
    expect(m).not.toBeNull();
    expect(m?.urls.shell).toBe('/assets/shell.glb');
    expect(m?.urls.escalator).toBe('/assets/props/escalator.lod0.glb');
    expect(m?.urls['escalator-concourse']).toBe('/assets/props/escalator-concourse.lod0.glb');
    expect(m?.urls.lift).toBe('/assets/props/lift.lod0.glb');
    expect(m?.urls['entrance-stub']).toBe('/assets/props/entrance-stub.lod0.glb');
    expect(m?.crowdUrls['crowd-office'][2]).toBe('/assets/props/crowd-office.lod2.glb');
    expect(m?.payloadBytes).toBeGreaterThan(0);
  });

  it('parses a trimmed copy with level-0 urls and their byte sum', () => {
    const m = parseManifest(trimmed);
    expect(m?.urls.shell).toBe('/assets/shell.glb');
    expect(m?.urls.escalator).toBe('/assets/props/escalator.lod0.glb');
    expect(m?.urls.bench).toBe('/assets/props/bench.lod0.glb');
    expect(m?.urls.tvm).toBe('/assets/props/tvm.lod0.glb');
    expect(m?.crowdUrls['crowd-hijab']).toEqual([0, 1, 2].map((l) => `/assets/props/crowd-hijab.lod${l}.glb`));
    expect(m?.payloadBytes).toBe(100 + 10 + 1 + 2 + 3 + 4 + 5 + 6 + 8 + 9 + 10 + 11 + 12 + 13 + 14 + 15 + 4 * 303);
  });

  it('rejects a manifest from before the Studio batch or without every crowd LOD', () => {
    expect(parseManifest({ ...trimmed, assets: trimmed.assets.filter((a) => a.id !== 'planter') })).toBeNull();
    const assets = trimmed.assets.map((a) => (a.id === 'crowd-elder' ? { ...a, lods: a.lods.slice(0, 2) } : a));
    expect(parseManifest({ ...trimmed, assets })).toBeNull();
  });

  it('joins a custom base url', () => {
    expect(parseManifest(trimmed, 'https://cdn.example/a')?.urls.shell).toBe('https://cdn.example/a/shell.glb');
  });

  it('rejects a manifest from before the ESC-C, lift and entrance-stub props', () => {
    expect(parseManifest({ ...trimmed, assets: trimmed.assets.filter((a) => a.id !== 'lift') })).toBeNull();
  });

  it('rejects a manifest without the shell', () => {
    expect(parseManifest({ ...trimmed, assets: trimmed.assets.filter((a) => a.id !== 'shell') })).toBeNull();
  });

  it('rejects another schema version and non-objects', () => {
    expect(parseManifest({ ...trimmed, schemaVersion: 2 })).toBeNull();
    expect(parseManifest(null)).toBeNull();
    expect(parseManifest('x')).toBeNull();
  });

  it('rejects an asset without a level-0 path', () => {
    const assets = trimmed.assets.map((a) => (a.id === 'bench' ? { ...a, lods: [{ level: 1, path: 'b', bytes: 1 }] } : a));
    expect(parseManifest({ ...trimmed, assets })).toBeNull();
  });
});

describe('loadManifest', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('fetches manifest.json under the base url', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: () => Promise.resolve(trimmed) });
    vi.stubGlobal('fetch', fetchMock);
    const m = await loadManifest('/assets');
    expect(fetchMock).toHaveBeenCalledWith('/assets/manifest.json');
    expect(m?.urls.shell).toBe('/assets/shell.glb');
  });

  it('returns null with a warning on 404, network error and invalid json', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404, json: () => Promise.resolve({}) }));
    expect(await loadManifest('/assets')).toBeNull();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('network')));
    expect(await loadManifest('/assets')).toBeNull();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: () => Promise.resolve({ schemaVersion: 1 }) }));
    expect(await loadManifest('/assets')).toBeNull();
    expect(warn).toHaveBeenCalledTimes(3);
  });
});
