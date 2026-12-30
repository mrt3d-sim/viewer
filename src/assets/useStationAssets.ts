import { useThree } from '@react-three/fiber';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { LoadingManager, type BufferGeometry, type Material, type Mesh, type MeshStandardMaterial, type Object3D, type Texture } from 'three';
import { mirrorHall, mirrorPlatform, polishFloors } from '../scene/FloorMirror';
import { drawOnce, mirrorWhole } from '../scene/glass';
import { wearWalls } from '../scene/usedWalls';
import { MATERIAL_TOKENS } from '../scene/Placeholders';
import { prepare, uploadTextures } from '../scene/warmUp';
import { readAnchors, type Anchors } from './anchors';
import { closest } from './closeUp';
import { applyLightmaps, setLightmaps } from './lightmap';
import { createGltfLoader, parseLightmap } from './loaders';
import { CROWD_IDS, FIRST_IDS, LATE_IDS, type CloseId, type CrowdId, type FirstId, type LateId, type NearId, type StationManifest } from './manifest';
import { STALL_MS, type StationFiles } from './stationFiles';

type FirstPropId = Exclude<FirstId, 'shell' | 'signage'>;
export type PropId = FirstPropId | LateId;

export interface StationAssets {
  mode: 'manifest' | 'placeholder';
  /** null in placeholder mode (Placeholders.tsx draws the slabs). */
  shell: Object3D | null;
  signage: Object3D | null;
  /** Prototypes in the prop placement convention; place clones (shared geometry/materials). The late ones come one by one. */
  props: Record<FirstPropId, Object3D> & Partial<Record<LateId, Object3D>>;
  /** Of some props the models for close by (scene/nearAndFar.ts): `props` has those for afar. They come one by one. */
  near: Partial<Record<NearId, Object3D>>;
  /** Per crowd figure, its LOD 0, 1, 2 roots (one mesh each, in the prop convention); null until they are here. */
  crowd: Record<CrowdId, Object3D[]> | null;
  /** The files of the vehicles; null until they are here, and where there are none. The finest models come last, and never on a phone. */
  vehicles: { finest: Object3D | null; others: readonly [Object3D, Object3D] } | null;
  /** The shell shows its baked lightmaps, no longer the even light that stands in for them. */
  lit: boolean;
  /** Everything of the start is here; on a phone LOD 0 may still follow (`closeUrls`). */
  whole: boolean;
  anchors: Anchors;
}

export type StationAssetsState =
  /** `missing`: this server has no station, so the placeholder scene stands in. */
  | { status: 'loading' | 'missing' | 'failed'; assets: null }
  | { status: 'ready'; assets: StationAssets; lateFailed: boolean };

export interface LoadStep {
  step: 'download' | 'decode' | 'warm';
  /** Of this step, 0..1. */
  done: number;
}

function isTexture(v: unknown): v is Texture {
  return typeof v === 'object' && v !== null && (v as Texture).isTexture === true;
}

export function disposeObject(root: Object3D): void {
  const materials = new Set<Material>();
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    for (const m of [mesh.material].flat()) materials.add(m);
  });
  for (const m of materials) {
    // envMap is the scene environment, owned by Lighting, or a picture of FloorMirror.
    for (const [k, v] of Object.entries(m)) if (isTexture(v) && k !== 'envMap') v.dispose();
    m.dispose();
  }
}

function setShadows(root: Object3D, cast: boolean, receive: boolean): void {
  root.traverse((o) => {
    if ((o as Mesh).isMesh) {
      o.castShadow = cast;
      o.receiveShadow = receive;
    }
  });
}

/** The gates (also the fences beside the bus gates) keep the pale glass of the station files: a clear flap looks like a shadow on the floor. */
const PALE: readonly string[] = ['ticket-gate', 'ticket-gate-wide'];

/**
 * The glass of the station files is pale and mirrors next to nothing. Here all of it mirrors, and it takes the clear look of the tokens, so that one sees the train behind a shut
 * screen door, or in a lift their cool tint. The screen doors and the ticket machines mirror the room they stand in.
 */
function setLook(id: string, root: Object3D): void {
  const doors = id === 'psd-panel';
  const look = PALE.includes(id) ? null : MATERIAL_TOKENS[id.startsWith('lift') ? 'liftGlass' : 'glass'];
  root.traverse((o) => {
    for (const m of [(o as Mesh).material ?? []].flat() as MeshStandardMaterial[]) {
      if (doors) mirrorPlatform(m);
      if (id === 'tvm') mirrorHall(m);
      if (m.name !== 'mat.psd-glass') continue;
      if (doors) drawOnce(m);
      else m.onBeforeCompile = mirrorWhole;
      // Panes that have colours of their own (a frosted stripe on clear glass) keep them.
      if (!look || m.vertexColors) continue;
      m.color.set(look.color);
      m.opacity = look.opacity;
    }
  });
}

export interface StationLoading {
  /** What the first frame waits for: the entrance and the trains, also the light of the rooms (a view inside), or everything (capture mode). */
  until: 'first' | 'lit' | 'whole';
  onStep(step: LoadStep): void;
  /** Settles once the first view is drawn; the work on the rest would hold it up. */
  opened: Promise<void>;
  /** Filled by the hook: after a failure, tries again what is missing. */
  retry: RefObject<() => void>;
}

/** Camera checks (ms) for LOD 0 on a phone. */
const CLOSE_CHECK_MS = 250;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Order of the late files: what the entrance shows from afar (first the people, then the vehicles), the light of the rooms, furniture, then trains and machines, people and vehicles from close by. */
function lateSteps(m: StationManifest): [people: string[], vehicles: readonly string[], light: string[], ...rest: string[][]] {
  return [
    CROWD_IDS.flatMap((id) => m.crowdUrls[id].slice(1)),
    m.vehicleUrls?.others ?? [],
    Object.values(m.lightmapUrls),
    LATE_IDS.map((id) => m.urls[id]),
    Object.values(m.nearUrls),
    [...CROWD_IDS.filter((id) => !m.closeUrls[id]).map((id) => m.crowdUrls[id][0]!), ...(m.vehicleUrls?.finest ? [m.vehicleUrls.finest] : [])],
  ];
}

export function lateUrls(m: StationManifest): string[] {
  return lateSteps(m).flat();
}

/**
 * Loads the station in two parts. First what the entrance and the first flight show; then, in state updates of their own,
 * the rest (`lateSteps`).
 */
export function useStationAssets(
  files: StationFiles,
  { until, onStep, opened, retry }: StationLoading,
): StationAssetsState {
  const gl = useThree((s) => s.gl);
  const get = useThree((s) => s.get);
  const [state, setState] = useState<StationAssetsState>({ status: 'loading', assets: null });
  const stepRef = useRef(onStep);

  useEffect(() => {
    stepRef.current = onStep;
  }, [onStep]);

  useEffect(() => {
    let cancelled = false;
    const loader = createGltfLoader(gl, new LoadingManager());
    const roots: Object3D[] = [];
    const lightmaps: Texture[] = [];
    const parse = async (url: string): Promise<Object3D> => {
      const gltf = await loader.parseAsync(await files.get(url), '');
      files.release(url);
      roots.push(gltf.scene);
      if (cancelled) disposeObject(gltf.scene);
      return gltf.scene;
    };
    const warm = (objects: readonly Object3D[]) => prepare(gl, objects, get().camera, get().scene);

    const loadFirst = async (m: StationManifest): Promise<{ first: StationAssets; lit: MeshStandardMaterial[] }> => {
      const urls: string[] = FIRST_IDS.map((id) => m.urls[id]);
      if (until === 'lit') urls.push(...Object.values(m.lightmapUrls));
      if (until === 'whole') urls.push(...lateUrls(m));
      const total = urls.reduce((sum, url) => sum + m.bytes[url]!, 0);
      const report = (): void => stepRef.current({ step: 'download', done: Math.min(1, files.received(urls) / Math.max(1, total)) });
      const off = files.onReceive(report);
      let decoded = 0;
      try {
        report();
        const downloaded = Promise.all(urls.map((url) => files.get(url))).then(() => true, () => false);
        const scenes = FIRST_IDS.map(async (id) => {
          const root = await parse(m.urls[id]);
          decoded++;
          // Files that come early are decoded while others still download: the bar must not run back.
          void downloaded.then((all) => all && stepRef.current({ step: 'decode', done: decoded / FIRST_IDS.length }));
          return [id, root] as const;
        });
        const { shell, signage, ...props } = Object.fromEntries(await Promise.all(scenes)) as unknown as Record<FirstId, Object3D>;
        const lit = applyLightmaps(shell, get().scene.environment);
        polishFloors(lit);
        wearWalls(lit);
        for (const [id, root] of Object.entries({ shell, ...props })) setLook(id, root);
        // The beams over the screen doors are of one steel with the railings of both floors.
        for (const name of ['SHELL-psd-rail-1', 'SHELL-psd-rail-2']) {
          const beam = shell.getObjectByName(name) as Mesh<BufferGeometry, MeshStandardMaterial> | undefined;
          if (beam) mirrorPlatform((beam.material = beam.material.clone()));
        }
        setShadows(shell, false, true);
        // Entrances and street (D1): the sun's shadows on the pavement; the street is drawn only outdoors.
        const street = shell.getObjectByName('SHELL-street');
        if (street) setShadows(street, true, true);
        setShadows(signage, false, false);
        for (const p of Object.values(props)) setShadows(p, true, true);
        return { first: { mode: 'manifest', shell, signage, props, near: {}, crowd: null, vehicles: null, lit: false, whole: false, anchors: readAnchors(shell) }, lit };
      } finally {
        off();
      }
    };

    /** Each part is shown once its textures and programs are on the GPU. */
    const loadLate = async (
      m: StationManifest,
      first: StationAssets,
      lit: readonly MeshStandardMaterial[],
      show: (part: Partial<StationAssets>) => void,
    ): Promise<void> => {
      // One step after the other on the line, however long decoding takes.
      void lateSteps(m).reduce<Promise<unknown>>((before, step) => before.then(() => Promise.all(step.map((url) => files.get(url)))), Promise.resolve()).catch(() => undefined);

      const figures = {} as Record<CrowdId, Object3D[]>;
      const people = async (): Promise<void> => {
        const far = await Promise.all(CROWD_IDS.map(async (id) => [id, await Promise.all(m.crowdUrls[id].slice(1).map(parse))] as const));
        await warm(far.flatMap(([, lods]) => lods));
        if (cancelled) return;
        for (const [id, lods] of far) figures[id] = [lods[0]!, ...lods];
        show({ crowd: { ...figures } });
      };
      let vehicles = null as StationAssets['vehicles'];
      const traffic = async (): Promise<void> => {
        if (!m.vehicleUrls) return;
        const [middle, coarse] = await Promise.all(m.vehicleUrls.others.map(parse));
        if (cancelled) return;
        vehicles = { finest: null, others: [middle!, coarse!] };
        show({ vehicles });
      };
      const light = async (): Promise<void> => {
        // The line brings people and vehicles first, whether they come or not; a view inside has fetched the light already.
        if (until === 'first') await Promise.allSettled(lateSteps(m).slice(0, 2).flat().map((url) => files.get(url)));
        const names = Object.keys(m.lightmapUrls);
        const maps = await Promise.all(names.map(async (name) => parseLightmap(loader, await files.get(m.lightmapUrls[name]!))));
        names.forEach((name) => files.release(m.lightmapUrls[name]!));
        lightmaps.push(...maps);
        if (cancelled) return;
        for (const map of maps) gl.initTexture(map);
        setLightmaps(lit, Object.fromEntries(names.map((name, i) => [name, maps[i]!])));
        show({ lit: true });
      };
      if (until === 'lit') await light();
      if (until !== 'whole') await opened;
      // All to their end: one that still shows its part after the other has failed would take back the notice of the failure.
      const [cars, ...rest] = await Promise.allSettled([traffic(), people(), ...(until === 'lit' ? [] : [light()])]);
      for (const part of rest) if (part.status === 'rejected') throw part.reason;
      if (cancelled) return;

      let props = first.props;
      for (const id of LATE_IDS) {
        const root = await parse(m.urls[id]);
        setLook(id, root);
        await warm([root]);
        if (cancelled) return;
        props = { ...props, [id]: root };
        show({ props });
      }

      let closeBy = first.near;
      for (const [id, url] of Object.entries(m.nearUrls)) {
        const root = await parse(url);
        await uploadTextures(gl, [root]);
        if (cancelled) return;
        setLook(id, root);
        // The model for afar throws the shadow at any distance.
        setShadows(root, false, true);
        closeBy = { ...closeBy, [id]: root };
        show({ near: closeBy });
      }

      const near = await Promise.all(CROWD_IDS.filter((id) => !m.closeUrls[id]).map(async (id) => [id, await parse(m.crowdUrls[id][0]!)] as const));
      await warm(near.map(([, root]) => root));
      if (cancelled) return;
      for (const [id, root] of near) figures[id] = [root, ...figures[id].slice(1)];
      show({ crowd: { ...figures } });
      // Vehicles are decoration: all of the station is there before the notice that they are missing.
      if (cars.status === 'rejected') throw cars.reason;
      const finest = m.vehicleUrls?.finest ? await parse(m.vehicleUrls.finest) : null;
      if (cancelled) return;
      show({ vehicles: vehicles && { ...vehicles, finest }, whole: true });
      await files.prune();

      // Phones: LOD 0 one at a time, the nearest first, and it stays.
      const waiting = new Set(Object.keys(m.closeUrls) as CloseId[]);
      while (waiting.size > 0 && !cancelled) {
        await sleep(CLOSE_CHECK_MS);
        const id = closest(get().scene, waiting, get().camera.position);
        if (!id) continue;
        try {
          const root = await parse(m.closeUrls[id]!);
          setLook(id, root);
          await warm([root]);
          if (cancelled) return;
          waiting.delete(id);
          if (id in figures) {
            figures[id as CrowdId] = [root, ...figures[id as CrowdId].slice(1)];
            show({ crowd: { ...figures } });
          } else {
            props = { ...props, [id]: root };
            show({ props });
          }
        } catch (err) {
          // Nothing is missing on screen: LOD 1 stands there.
          console.warn(`[viewer] ${id} from close by failed to load (${String(err)})`);
          await sleep(STALL_MS);
        }
      }
    };

    /** Runs `part` until it succeeds: after a failure it waits for `retry`. */
    const persist = async <T,>(part: () => Promise<T>, onFail: () => void): Promise<T> => {
      for (;;) {
        try {
          return await part();
        } catch (err) {
          if (cancelled) throw err;
          console.warn(`[viewer] the station failed to load (${String(err)})`);
          onFail();
          await new Promise<void>((resolve) => (retry.current = resolve));
        }
      }
    };

    const run = async (): Promise<void> => {
      const fail = (): void => setState({ status: 'failed', assets: null });
      const start = async () => {
        setState({ status: 'loading', assets: null });
        const m = await files.manifest();
        return m && { m, ...(await loadFirst(m)) };
      };
      const loaded = await persist(start, fail);
      if (cancelled) return;
      if (!loaded) return setState({ status: 'missing', assets: null });
      let assets = loaded.first;
      const ready = (lateFailed = false): void => setState({ status: 'ready', assets, lateFailed });
      const enough = (): boolean => until === 'first' || assets.whole || (until === 'lit' && assets.lit);
      const late = () => {
        if (enough()) ready();
        return loadLate(loaded.m, loaded.first, loaded.lit, (part) => {
          assets = { ...assets, ...part };
          if (enough()) ready();
        });
      };
      await persist(late, () => (enough() ? ready(true) : fail()));
    };
    // Only a cancelled run rejects.
    run().catch(() => undefined);

    return () => {
      cancelled = true;
      loader.ktx2Loader?.dispose();
      for (const root of roots) disposeObject(root);
      for (const map of lightmaps) map.dispose();
    };
  }, [files, until, opened, retry, gl, get]);

  return state;
}
