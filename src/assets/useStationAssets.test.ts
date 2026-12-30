import { act, renderHook, waitFor } from '@testing-library/react';
import { BufferGeometry, Group, Mesh, MeshStandardMaterial, type Object3D } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MATERIAL_TOKENS } from '../scene/Placeholders';
import { ASSET_IDS, CROWD_IDS, LATE_IDS, parseManifest } from './manifest';
import { createStationFiles } from './stationFiles';
import { lateUrls, useStationAssets } from './useStationAssets';

const { three } = vi.hoisted(() => ({ three: { gl: { initTexture: () => undefined }, get: () => ({ camera: { position: { x: 0, y: 0, z: 0 } }, scene: { environment: null } }) } }));
vi.mock('@react-three/fiber', () => ({ useThree: (select: (s: unknown) => unknown) => select(three) }));
/** Every file holds a floor with a light map, a pane of glass and a wall with a light map. */
const scene = () =>
  new Group().add(
    new Mesh(new BufferGeometry(), Object.assign(new MeshStandardMaterial({ name: 'mat.floor-platform@platform' }), { userData: { lightMap: 'l' } })),
    new Mesh(new BufferGeometry(), new MeshStandardMaterial({ name: 'mat.psd-glass', color: '#DDE6EC', opacity: 0.25, transparent: true })),
    new Mesh(new BufferGeometry(), Object.assign(new MeshStandardMaterial({ name: 'mat.wall-white@concourse' }), { userData: { lightMap: 'l' } })),
  );
vi.mock('./loaders', () => ({ createGltfLoader: () => ({ parseAsync: async () => ({ scene: scene() }), ktx2Loader: null }), parseLightmap: async () => ({ dispose: () => undefined }) }));
vi.mock('../scene/warmUp', () => ({ prepare: async () => undefined }));
vi.mock('./anchors', () => ({ readAnchors: () => ({}) }));

const raw = {
  schemaVersion: 1,
  assets: [...ASSET_IDS, ...CROWD_IDS, 'vehicles'].map((id) => ({
    id,
    lods: [0, 1, 2].map((level) => ({ level, path: `${id}.lod${level}.glb`, bytes: 1 })),
    ...(id === 'shell' ? { lightmaps: [{ name: 'l', path: 'l.ktx2', bytes: 1 }] } : {}),
  })),
};
const names = (phone: boolean) => lateUrls(parseManifest(raw, '/a', phone)!).map((url) => url.slice(3));
const far = [...CROWD_IDS, 'vehicles'].flatMap((id) => [`${id}.lod1.glb`, `${id}.lod2.glb`]);

describe('lateUrls', () => {
  it('brings people and vehicles from afar before the light, then furniture, people and vehicles from close by', () => {
    expect(names(false)).toEqual([...far, 'l.ktx2', ...LATE_IDS.map((id) => `${id}.lod0.glb`), ...CROWD_IDS.map((id) => `${id}.lod0.glb`), 'vehicles.lod0.glb']);
  });

  it('has no LOD 0 on a phone', () => {
    expect(names(true)).toEqual([...far, 'l.ktx2', ...LATE_IDS.map((id) => `${id}.lod1.glb`)]);
  });
});

describe('useStationAssets', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks for no further file once the text has taken the place of the 3D view', async () => {
    const asked: string[] = [];
    const answers: (() => void)[] = [];
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      if (url.endsWith('manifest.json')) return Promise.resolve(new Response(JSON.stringify(raw), { headers: { 'content-type': 'application/json' } }));
      asked.push(url);
      return new Promise((resolve, reject) => {
        answers.push(() => resolve(new Response(new Uint8Array([1]))));
        init?.signal?.addEventListener('abort', () => reject(new Error('given up')));
      });
    });
    const answerAll = () =>
      act(async () => {
        for (const answer of answers.splice(0)) answer();
        await new Promise((resolve) => setTimeout(resolve, 20));
      });

    const files = createStationFiles('/a', false);
    const loading = { until: 'first', onStep: () => undefined, opened: Promise.resolve(), retry: { current: () => undefined } } as const;
    const { result, unmount } = renderHook(() => useStationAssets(files, loading));
    await answerAll();
    await answerAll();
    expect(result.current.status, 'the first view stands').toBe('ready');
    const floor = result.current.assets!.shell!.children[0] as Mesh<BufferGeometry, MeshStandardMaterial>;
    expect(floor.material.customProgramCacheKey(), 'and its floors are polished').toBe(floor.material.name);
    const wall = result.current.assets!.shell!.children[2] as Mesh<BufferGeometry, MeshStandardMaterial>;
    expect(wall.material.customProgramCacheKey(), 'and its walls are used').toBe('used concourse');
    expect(floor.material.color.getHexString(), 'the glass alone changes').toBe('ffffff');
    const { shell, props } = result.current.assets!;
    const glass = (root: Object3D) => (root.children[1] as Mesh<BufferGeometry, MeshStandardMaterial>).material;
    const looks = { ...props, shell: shell! };
    const clear = (Object.keys(looks) as (keyof typeof looks)[]).filter((id) => glass(looks[id]!).opacity === MATERIAL_TOKENS.glass.opacity && `#${glass(looks[id]!).color.getHexString()}` === MATERIAL_TOKENS.glass.color.toLowerCase());
    expect(clear.sort(), 'and the train shows behind a shut screen door, while gates and lifts keep their pale glass').toEqual(['escalator', 'escalator-concourse', 'psd-panel', 'shell']);
    const before = asked.length;
    expect(before, 'and the late files have begun').toBeLessThan(lateUrls(parseManifest(raw, '/a', false)!).length);
    unmount();
    files.stop();
    for (let i = 0; i < 5; i++) await answerAll();
    expect(asked.slice(before)).toEqual([]);
  });

  it.each([['a computer', false], ['a phone', true]])('shows the vehicles after the first view, and the finest models last, which a phone does without: on %s', async (_, phone) => {
    const held = new Map<string, () => void>();
    vi.stubGlobal('fetch', (url: string) => {
      if (url.endsWith('manifest.json')) return Promise.resolve(new Response(JSON.stringify(raw), { headers: { 'content-type': 'application/json' } }));
      return new Promise((resolve) => {
        const answer = (): void => resolve(new Response(new Uint8Array([1])));
        if (url.includes('vehicles')) held.set(url.slice(3), answer);
        else answer();
      });
    });
    const files = createStationFiles('/a', phone);
    const loading = { until: 'first', onStep: () => undefined, opened: Promise.resolve(), retry: { current: () => undefined } } as const;
    const { result, unmount } = renderHook(() => useStationAssets(files, loading));
    const [finest, ...others] = [0, 1, 2].map((level) => `vehicles.lod${level}.glb`);
    await waitFor(() => expect([...held.keys()]).toEqual(others));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect([result.current.status, result.current.assets!.vehicles, result.current.assets!.lit], 'the light of the rooms waits for them').toEqual(['ready', null, false]);
    for (const answer of held.values()) answer();
    await waitFor(() => expect(result.current.assets!.vehicles).toEqual({ finest: null, others: [expect.anything(), expect.anything()] }));
    if (!phone) {
      await waitFor(() => expect(held.has(finest!)).toBe(true));
      expect(result.current.assets!.whole).toBe(false);
      held.get(finest!)!();
    }
    await waitFor(() => expect(result.current.assets!.whole).toBe(true));
    expect([result.current.assets!.vehicles!.finest === null, held.has(finest!)]).toEqual([phone, !phone]);
    unmount();
    files.stop();
  });
});
