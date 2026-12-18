import { useThree } from '@react-three/fiber';
import { useEffect, useRef, useState } from 'react';
import { LoadingManager, type Material, type Mesh, type Object3D, type Texture } from 'three';
import { applyLightmaps } from './lightmap';
import { readAnchors, type Anchors } from './anchors';
import { createGltfLoader } from './loaders';
import { ASSET_IDS, CROWD_IDS, type AssetId, type CrowdId, type StationManifest } from './manifest';

export type PropId = Exclude<AssetId, 'shell' | 'signage'>;

export interface StationAssets {
  mode: 'manifest' | 'placeholder';
  /** null in placeholder mode (Placeholders.tsx draws the slabs). */
  shell: Object3D | null;
  signage: Object3D | null;
  /** Prototypes in the prop placement convention; place clones (shared geometry/materials). */
  props: Record<PropId, Object3D>;
  /** Per crowd figure, its LOD 0, 1, 2 roots (one mesh each, in the prop convention). */
  crowd: Record<CrowdId, Object3D[]>;
  anchors: Anchors;
}

export type StationAssetsState =
  | { status: 'loading'; assets: null }
  | { status: 'ready'; assets: StationAssets }
  | { status: 'failed'; assets: null };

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
    // envMap is the scene environment, owned by Lighting.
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

/** Loads every glb the manifest parse lists (level 0, all crowd LODs) with one LoadingManager; progress by bytes, 0..1. */
export function useStationAssets(
  manifest: StationManifest | null,
  onProgress?: (progress: number) => void,
): StationAssetsState {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const [state, setState] = useState<StationAssetsState>({ status: 'loading', assets: null });
  const progressRef = useRef(onProgress);

  useEffect(() => {
    progressRef.current = onProgress;
  }, [onProgress]);

  useEffect(() => {
    if (!manifest) return;
    let cancelled = false;
    const manager = new LoadingManager();
    const loader = createGltfLoader(gl, manager);
    const bytes = new Map<string, number>();
    const loadedRoots: Object3D[] = [];
    let reported = 0;
    const report = (): void => {
      let sum = 0;
      for (const b of bytes.values()) sum += b;
      const p = Math.min(0.99, sum / Math.max(1, manifest.payloadBytes));
      if (p - reported >= 0.01) {
        reported = p;
        progressRef.current?.(p);
      }
    };
    const load = async (url: string): Promise<Object3D> => {
      const gltf = await loader.loadAsync(url, (e) => {
        bytes.set(url, e.loaded);
        report();
      });
      if (cancelled) disposeObject(gltf.scene);
      else loadedRoots.push(gltf.scene);
      return gltf.scene;
    };

    Promise.all([
      Promise.all(ASSET_IDS.map(async (id) => [id, await load(manifest.urls[id])] as const)),
      Promise.all(CROWD_IDS.map(async (id) => [id, await Promise.all(manifest.crowdUrls[id].map(load))] as const)),
    ])
      .then(([entries, crowdEntries]) => {
        if (cancelled) return;
        const scenes = Object.fromEntries(entries) as unknown as Record<AssetId, Object3D>;
        const { shell, signage, ...props } = scenes;
        const crowd = Object.fromEntries(crowdEntries) as unknown as Record<CrowdId, Object3D[]>;
        applyLightmaps(shell, scene.environment);
        setShadows(shell, false, true);
        // Entrances and street (D1): the sun's shadows on the pavement; the street is drawn only outdoors.
        const street = shell.getObjectByName('SHELL-street');
        if (street) setShadows(street, true, true);
        setShadows(signage, false, false);
        for (const p of Object.values(props)) setShadows(p, true, true);
        const assets: StationAssets = { mode: 'manifest', shell, signage, props, crowd, anchors: readAnchors(shell) };
        progressRef.current?.(1);
        setState({ status: 'ready', assets });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        console.warn(`[viewer] station assets failed to load (${String(err)}); using placeholder scene`);
        setState({ status: 'failed', assets: null });
      });

    return () => {
      cancelled = true;
      loader.ktx2Loader?.dispose();
      for (const root of loadedRoots) disposeObject(root);
      loadedRoots.length = 0;
    };
  }, [manifest, gl, scene]);

  return state;
}
