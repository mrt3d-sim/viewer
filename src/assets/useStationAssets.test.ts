import { describe, expect, it } from 'vitest';
import { ASSET_IDS, CROWD_IDS, LATE_IDS, parseManifest } from './manifest';
import { lateUrls } from './useStationAssets';

const raw = {
  schemaVersion: 1,
  assets: [...ASSET_IDS, ...CROWD_IDS].map((id) => ({
    id,
    lods: [0, 1, 2].map((level) => ({ level, path: `${id}.lod${level}.glb`, bytes: 1 })),
    ...(id === 'shell' ? { lightmaps: [{ name: 'l', path: 'l.ktx2', bytes: 1 }] } : {}),
  })),
};
const names = (phone: boolean) => lateUrls(parseManifest(raw, '/a', phone)!).map((url) => url.slice(3));
const far = CROWD_IDS.flatMap((id) => [`${id}.lod1.glb`, `${id}.lod2.glb`]);

describe('lateUrls', () => {
  it('brings people from afar before the light, then furniture and people from close by', () => {
    expect(names(false)).toEqual([...far, 'l.ktx2', ...LATE_IDS.map((id) => `${id}.lod0.glb`), ...CROWD_IDS.map((id) => `${id}.lod0.glb`)]);
  });

  it('has no LOD 0 on a phone', () => {
    expect(names(true)).toEqual([...far, 'l.ktx2', ...LATE_IDS.map((id) => `${id}.lod1.glb`)]);
  });
});
