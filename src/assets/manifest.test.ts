import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ASSET_IDS, CROWD_IDS, FIRST_IDS, LATE_IDS, loadManifest, parseManifest, type StationManifest } from './manifest';

const distManifest = resolve(process.cwd(), '../assets/dist/manifest.json');

function lod0(id: string, kind: string, path: string, bytes: number) {
  return { id, kind, lods: [{ level: 0, path, bytes }, ...[1, 2].map((level) => ({ level, path: path.replace('lod0', `lod${level}`), bytes: 1 }))] };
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
    lod0('platform-bench', 'prop', 'props/platform-bench.lod0.glb', 6),
    lod0('sign-frame', 'prop', 'props/sign-frame.lod0.glb', 7),
    lod0('escalator-concourse', 'prop', 'props/escalator-concourse.lod0.glb', 8),
    lod0('lift', 'prop', 'props/lift.lod0.glb', 9),
    lod0('lift-street', 'prop', 'props/lift-street.lod0.glb', 10),
    lod0('tvm', 'prop', 'props/tvm.lod0.glb', 11),
    lod0('service-booth', 'prop', 'props/service-booth.lod0.glb', 12),
    lod0('waste-bin', 'prop', 'props/waste-bin.lod0.glb', 13),
    lod0('planter', 'prop', 'props/planter.lod0.glb', 14),
    lod0('extinguisher-cabinet', 'prop', 'props/extinguisher-cabinet.lod0.glb', 15),
    lod0('ticket-gate-wide', 'prop', 'props/ticket-gate-wide.lod0.glb', 16),
    lod0('crowd-wheelchair', 'prop', 'props/crowd-wheelchair.lod0.glb', 17),
    ...CROWD_IDS.map((id) => ({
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
    expect(m?.urls.lift).toBe('/assets/props/lift.lod1.glb');
    expect(m?.nearUrls.lift).toBe('/assets/props/lift.lod0.glb');
    for (const id of ASSET_IDS) expect(m?.urls[id], id).toMatch(/^\/assets\/.+\.glb$/);
    expect(Object.keys(m?.crowdUrls ?? {})).toHaveLength(6);
    expect(m?.crowdUrls['crowd-woman-casual'][2]).toBe('/assets/props/crowd-woman-casual.lod2.glb');
    expect(m?.crowdUrls['crowd-office'][2]).toBe('/assets/props/crowd-office.lod2.glb');
    expect(m?.bytes[m.urls.shell]).toBeGreaterThan(0);
  });

  it('parses a trimmed copy with the urls and the size of each file', () => {
    const m = parseManifest(trimmed);
    expect(m?.urls.shell).toBe('/assets/shell.glb');
    expect(m?.urls.escalator).toBe('/assets/props/escalator.lod0.glb');
    expect(m?.urls['platform-bench']).toBe('/assets/props/platform-bench.lod0.glb');
    expect(m?.crowdUrls['crowd-hijab']).toEqual([0, 1, 2].map((l) => `/assets/props/crowd-hijab.lod${l}.glb`));
    expect(m?.bytes['/assets/shell.glb']).toBe(100);
    const [threeLevels, twoLevels] = [['ratangga-head', 'ratangga-middle', 'psd-panel'], ['ticket-gate', 'ticket-gate-wide', 'lift', 'lift-street']];
    expect(Object.keys(m?.bytes ?? {})).toHaveLength(ASSET_IDS.length + LATE_IDS.length + 2 * threeLevels.length + twoLevels.length + 3 * CROWD_IDS.length);
    expect(m?.closeUrls).toEqual({});
    expect(m?.lightmapUrls, 'none: they are still inside the shell').toEqual({});
  });

  /** The level of each file, by kind. */
  const levels = (urls: Partial<Record<string, string>>) => Object.fromEntries(Object.entries(urls).map(([id, url]) => [id, Number(/lod(\d)/.exec(url!)?.[1] ?? 0)]));

  it('starts with the train, the gates, the lifts and the screen doors for afar; LOD 0 of them comes later on a desktop and never on a phone', () => {
    const [desktop, phone] = [parseManifest(trimmed)!, parseManifest(trimmed, '/assets', true)!];
    const afar = { 'ratangga-head': 2, 'ratangga-middle': 2, 'psd-panel': 2, 'ticket-gate': 1, 'ticket-gate-wide': 1, lift: 1, 'lift-street': 1 };
    for (const { urls } of [desktop, phone]) {
      const first = Object.fromEntries(FIRST_IDS.map((id) => [id, urls[id]]));
      expect(levels(first)).toEqual({ shell: 0, signage: 0, escalator: 0, 'escalator-concourse': 0, ...afar });
    }
    expect(levels(desktop.nearUrls)).toEqual({ ...Object.fromEntries(Object.keys(afar).map((id) => [id, 0])), tvm: 0 });
    expect(desktop.urls.tvm).toBe('/assets/props/tvm.lod1.glb');
    expect(levels(phone.nearUrls)).toEqual({ 'ratangga-head': 1, 'ratangga-middle': 1, 'psd-panel': 1 });
  });

  it('starts all the same with a station from before, which has LOD 0 alone of those', () => {
    const before = { ...trimmed, assets: trimmed.assets.map((a) => (FIRST_IDS.some((id) => id === a.id) ? { ...a, lods: a.lods.slice(0, 1) } : a)) };
    for (const phone of [false, true]) {
      const { urls, nearUrls } = parseManifest(before, '/assets', phone) as StationManifest;
      for (const id of FIRST_IDS) expect(urls[id], id).not.toMatch(/lod[12]/);
      expect(Object.keys(nearUrls)).toEqual(phone ? [] : ['tvm']);
    }
  });

  it('starts a phone with LOD 1 of the late assets and keeps LOD 0 of them and of the figures for close by', () => {
    const [desktop, phone] = [parseManifest(trimmed)!, parseManifest(trimmed, '/assets', true)!];
    for (const id of LATE_IDS) {
      expect(phone.urls[id], id).toBe(`/assets/props/${id}.lod1.glb`);
      expect(phone.closeUrls[id], id).toBe(`/assets/props/${id}.lod0.glb`);
      if (id !== 'tvm') expect(desktop.urls[id], id).toBe(phone.closeUrls[id]);
    }
    for (const id of CROWD_IDS) expect(phone.closeUrls[id], id).toBe(phone.crowdUrls[id][0]);
    // prune keeps what `bytes` names.
    expect(Object.keys(phone.bytes).sort()).toEqual(Object.keys(desktop.bytes).sort());
  });

  it('lists the lightmaps that packStation put beside the shell', () => {
    const withLightmaps = (lightmaps: object[]) => ({ ...trimmed, assets: trimmed.assets.map((a) => (a.id === 'shell' ? { ...a, lightmaps } : a)) });
    const m = parseManifest(withLightmaps([{ name: 'lightmap-platform', path: 'h/l.ktx2', bytes: 9 }]));
    expect(m?.lightmapUrls).toEqual({ 'lightmap-platform': '/assets/h/l.ktx2' });
    expect(m?.bytes['/assets/h/l.ktx2']).toBe(9);
    expect(parseManifest(withLightmaps([{ name: 'lightmap-platform' }]))).toBeNull();
  });

  it('knows the vehicles: a phone does without the finest models, and a station without vehicles still opens', () => {
    const vehicles = { id: 'vehicles', kind: 'prop', lods: [0, 1, 2].map((level) => ({ level, path: `props/vehicles.lod${level}.glb`, bytes: 1 })) };
    const [desktop, phone] = [false, true].map((small) => parseManifest({ ...trimmed, assets: [...trimmed.assets, vehicles] }, '/assets', small)!) as [StationManifest, StationManifest];
    const [finest, ...others] = vehicles.lods.map(({ path }) => `/assets/${path}`);
    expect(desktop.vehicleUrls).toEqual({ finest, others });
    expect(phone.vehicleUrls).toEqual({ finest: null, others });
    expect(Object.keys(phone.bytes).sort(), 'prune keeps what `bytes` names').toEqual(Object.keys(desktop.bytes).sort());
    expect(parseManifest(trimmed)?.vehicleUrls).toBeNull();
    expect(parseManifest({ ...trimmed, assets: [...trimmed.assets, { ...vehicles, lods: vehicles.lods.slice(0, 2) }] })?.vehicleUrls).toBeNull();
  });

  it('splits the assets into those of the first frame and the late ones', () => {
    expect([...FIRST_IDS, ...LATE_IDS].sort()).toEqual([...ASSET_IDS].sort());
    expect(FIRST_IDS).toContain('ratangga-head');
  });

  it('rejects a manifest from before the Studio batch or without every crowd LOD', () => {
    expect(parseManifest({ ...trimmed, assets: trimmed.assets.filter((a) => a.id !== 'planter') })).toBeNull();
    const assets = trimmed.assets.map((a) => (a.id === 'crowd-elder' ? { ...a, lods: a.lods.slice(0, 2) } : a));
    expect(parseManifest({ ...trimmed, assets })).toBeNull();
  });

  it('joins a custom base url', () => {
    expect(parseManifest(trimmed, 'https://cdn.example/a')?.urls.shell).toBe('https://cdn.example/a/shell.glb');
  });

  it('rejects a manifest from before the ESC-C and lift props', () => {
    expect(parseManifest({ ...trimmed, assets: trimmed.assets.filter((a) => a.id !== 'lift') })).toBeNull();
  });

  it('rejects a manifest from before layout v2 (entrance-stub, no lift-street)', () => {
    const before = trimmed.assets.map((a) =>
      a.id === 'lift-street' ? lod0('entrance-stub', 'prop', 'props/entrance-stub.lod0.glb', 10) : a,
    );
    expect(parseManifest({ ...trimmed, assets: before })).toBeNull();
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
    const assets = trimmed.assets.map((a) => (a.id === 'platform-bench' ? { ...a, lods: [{ level: 1, path: 'b', bytes: 1 }] } : a));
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
    const m = await loadManifest('/assets', false);
    expect(fetchMock).toHaveBeenCalledWith('/assets/manifest.json');
    expect(m?.urls.shell).toBe('/assets/shell.glb');
  });

  it('rejects when the server fails or cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('network')));
    await expect(loadManifest('/assets', false)).rejects.toThrow('network');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 502 }));
    await expect(loadManifest('/assets', false)).rejects.toThrow('502');
  });

  it('returns null with a warning on 404 and on a manifest it cannot read', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404, json: () => Promise.resolve({}) }));
    expect(await loadManifest('/assets', false)).toBeNull();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: () => Promise.reject(new SyntaxError('html')) }));
    expect(await loadManifest('/assets', false)).toBeNull();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: () => Promise.resolve({ schemaVersion: 1 }) }));
    expect(await loadManifest('/assets', false)).toBeNull();
    expect(warn).toHaveBeenCalledTimes(3);
  });
});
