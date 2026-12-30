import { act, renderHook, waitFor } from '@testing-library/react';
import { BufferGeometry, DoubleSide, FrontSide, Group, Mesh, MeshStandardMaterial, Texture, type Object3D } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ROOMS } from '../scene/FloorMirror';
import { mirrorWhole } from '../scene/glass';
import { MATERIAL_TOKENS } from '../scene/Placeholders';
import { ASSET_IDS, CROWD_IDS, FIRST_IDS, LATE_IDS, parseManifest } from './manifest';
import { createStationFiles } from './stationFiles';
import { lateUrls, useStationAssets, type LoadStep } from './useStationAssets';

const { three } = vi.hoisted(() => ({ three: { gl: { initTexture: () => undefined }, get: () => ({ camera: { position: { x: 0, y: 0, z: 0 } }, scene: { environment: null } }) } }));
vi.mock('@react-three/fiber', () => ({ useThree: (select: (s: unknown) => unknown) => select(three) }));
/** Every file holds a floor with a light map, a pane of glass, a wall with a light map, a pane with colours of its own, and a railing and a beam of one steel. */
const scene = () => {
  const steel = new MeshStandardMaterial({ name: 'mat.stainless' });
  return new Group().add(
    new Mesh(new BufferGeometry(), Object.assign(new MeshStandardMaterial({ name: 'mat.floor-platform@platform' }), { userData: { lightMap: 'l' } })),
    new Mesh(new BufferGeometry(), new MeshStandardMaterial({ name: 'mat.psd-glass', color: '#DDE6EC', opacity: 0.25, transparent: true, side: DoubleSide })),
    new Mesh(new BufferGeometry(), Object.assign(new MeshStandardMaterial({ name: 'mat.wall-white@concourse' }), { userData: { lightMap: 'l' } })),
    new Mesh(new BufferGeometry(), new MeshStandardMaterial({ name: 'mat.psd-glass', color: '#DDE6EC', opacity: 0.25, transparent: true, side: DoubleSide, vertexColors: true })),
    new Mesh(new BufferGeometry(), steel),
    Object.assign(new Mesh(new BufferGeometry(), steel), { name: 'SHELL-psd-rail-1' }),
  );
};
vi.mock('./loaders', () => ({ createGltfLoader: () => ({ parseAsync: async () => ({ scene: scene() }), ktx2Loader: null }), parseLightmap: async () => ({ dispose: () => undefined }) }));
vi.mock('../scene/warmUp', () => ({ prepare: async () => undefined, uploadTextures: async () => undefined }));
vi.mock('./anchors', () => ({ readAnchors: () => ({}) }));
vi.mock('./closeUp', () => ({ closest: (_: unknown, names: ReadonlySet<string>) => (names.has('tvm') ? 'tvm' : null) }));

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
const ONCE_LOADED = ['ratangga-head', 'ratangga-middle', 'psd-panel', 'ticket-gate', 'ticket-gate-wide', 'lift', 'lift-street'] as const;

describe('lateUrls', () => {
  it('brings people and vehicles from afar before the light, then furniture, then trains, machines, people and vehicles from close by', () => {
    const furniture = LATE_IDS.map((id) => `${id}.lod${id === 'tvm' ? 1 : 0}.glb`);
    expect(names(false)).toEqual([...far, 'l.ktx2', ...furniture, ...ONCE_LOADED.map((id) => `${id}.lod0.glb`), 'tvm.lod0.glb', ...CROWD_IDS.map((id) => `${id}.lod0.glb`), 'vehicles.lod0.glb']);
  });

  it('has no LOD 0 on a phone', () => {
    expect(names(true)).toEqual([...far, 'l.ktx2', ...LATE_IDS.map((id) => `${id}.lod1.glb`), ...ONCE_LOADED.slice(0, 3).map((id) => `${id}.lod1.glb`)]);
  });
});

/** Its colour and how much it hides, that it mirrors, and that one sees one side of it. */
function lookOfGlass(root: Object3D, pane = 1): string {
  const { color, opacity, onBeforeCompile, side } = (root.children[pane] as Mesh<BufferGeometry, MeshStandardMaterial>).material;
  return `#${color.getHexString()} ${opacity}${onBeforeCompile === mirrorWhole ? ' mirrors' : ''}${side === FrontSide ? ' once' : ''}`;
}
/** How many of its parts mirror the hall, and how many the platform. */
function mirrors(root: Object3D): number[] {
  return ROOMS.map(({ picture }) => {
    picture.value = new Texture();
    const count = root.children.filter((o) => (o as Mesh<BufferGeometry, MeshStandardMaterial>).material.envMap === picture.value).length;
    picture.value = null;
    return count;
  });
}
const [CLEAR, TINTED] = [MATERIAL_TOKENS.glass, MATERIAL_TOKENS.liftGlass].map(({ color, opacity }) => `${color.toLowerCase()} ${opacity} mirrors`);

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
    const looks = Object.entries({ shell: shell!, ...props }).map(([id, root]) => [id, lookOfGlass(root)] as const);
    expect(looks.filter(([, look]) => look !== CLEAR), 'and the train shows behind a shut screen door, while the gates keep their pale glass').toEqual([
      ['lift', TINTED],
      ['lift-street', TINTED],
      ['psd-panel', `${CLEAR} once`],
      ['ticket-gate', '#dde6ec 0.25 mirrors'],
      ['ticket-gate-wide', '#dde6ec 0.25 mirrors'],
    ]);
    expect(lookOfGlass(props['psd-panel'], 3), 'a frosted stripe on clear glass stays').toBe('#dde6ec 0.25 mirrors once');
    expect([props['psd-panel'], props.lift, shell!].map(mirrors), 'all of the screen doors mirrors the platform, and the beam over them, not the railings').toEqual([[0, 6], [0, 0], [0, 1]]);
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

  it('vehicles whose file is broken keep nothing of the station back', async () => {
    vi.stubGlobal('fetch', async (url: string) =>
      url.endsWith('manifest.json')
        ? new Response(JSON.stringify(raw), { headers: { 'content-type': 'application/json' } })
        : new Response(new Uint8Array([1]), { status: url.includes('vehicles.lod1') ? 404 : 200 }),
    );
    const files = createStationFiles('/a', false);
    const loading = { until: 'first', onStep: () => undefined, opened: Promise.resolve(), retry: { current: () => undefined } } as const;
    const { result, unmount } = renderHook(() => useStationAssets(files, loading));
    await waitFor(() => expect(result.current).toMatchObject({ status: 'ready', lateFailed: true }));
    const { near, props, crowd, vehicles } = result.current.assets!;
    expect(vehicles).toBeNull();
    expect([Object.keys(near), LATE_IDS.filter((id) => !props[id])]).toEqual([[...ONCE_LOADED, 'tvm'], []]);
    expect(CROWD_IDS.filter((id) => crowd![id][0] === crowd![id][1]), 'whose finest model is missing').toEqual([]);
    unmount();
    files.stop();
  });

  it('the first view waits for no late file; then the models for close by come, throw no shadow of their own, and have the same glass', async () => {
    const m = parseManifest(raw, '/a', false)!;
    const first: string[] = FIRST_IDS.map((id) => m.urls[id]);
    let release = (): void => undefined;
    const late = new Promise<void>((resolve) => (release = resolve));
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.endsWith('manifest.json')) return new Response(JSON.stringify(raw), { headers: { 'content-type': 'application/json' } });
      if (!first.includes(url)) await late;
      return new Response(new Uint8Array([1]));
    });
    const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    const files = createStationFiles('/a', false);
    const steps: LoadStep[] = [];
    const loading = { until: 'first', onStep: (step: LoadStep) => steps.push(step), opened: Promise.resolve(), retry: { current: () => undefined } } as const;
    const { result, unmount } = renderHook(() => useStationAssets(files, loading));
    await settle();
    expect(result.current).toMatchObject({ status: 'ready', assets: { near: {}, whole: false } });
    expect(steps.at(-1), 'the bar does not count them').toEqual({ step: 'decode', done: 1 });
    release();
    await settle();
    const { near, props, whole } = result.current.assets!;
    expect(whole).toBe(true);
    expect(Object.keys(near)).toEqual([...ONCE_LOADED, 'tvm']);
    const shadows = (root: Object3D) => root.children.map(({ castShadow, receiveShadow }) => [castShadow, receiveShadow]);
    for (const id of ONCE_LOADED) {
      expect(shadows(near[id]!), id).toEqual(Array(6).fill([false, true]));
      expect(shadows(props[id]), id).toEqual(Array(6).fill([true, true]));
    }
    for (const id of ONCE_LOADED) expect(lookOfGlass(near[id]!), id).toBe(lookOfGlass(props[id]));
    expect([props.tvm!, near.tvm!, near['psd-panel']!].map(mirrors), 'the ticket machines mirror the hall').toEqual([[6, 0], [6, 0], [0, 6]]);
    unmount();
    files.stop();
  });

  it('on a phone the finer ticket machine takes the place of the other and mirrors the hall too', async () => {
    vi.stubGlobal('fetch', async (url: string) => (url.endsWith('manifest.json') ? new Response(JSON.stringify(raw), { headers: { 'content-type': 'application/json' } }) : new Response(new Uint8Array([1]))));
    const files = createStationFiles('/a', true);
    const loading = { until: 'first', onStep: () => undefined, opened: Promise.resolve(), retry: { current: () => undefined } } as const;
    const { result, unmount } = renderHook(() => useStationAssets(files, loading));
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    const first = result.current.assets!.props.tvm!;
    await act(() => new Promise((resolve) => setTimeout(resolve, 400)));
    const finer = result.current.assets!.props.tvm!;
    expect(finer === first).toBe(false);
    expect([first, finer].map(mirrors)).toEqual([[6, 0], [6, 0]]);
    unmount();
    files.stop();
  });
});
