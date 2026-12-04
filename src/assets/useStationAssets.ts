import { useThree } from '@react-three/fiber';
import { useEffect, useRef, useState } from 'react';
import { LoadingManager, type Material, type Mesh, type Object3D, type Texture } from 'three';
import { applyLightmaps } from './lightmap';
import { readAnchors, type Anchors } from './anchors';
import { createGltfLoader } from './loaders';
import { ASSET_IDS, type AssetId, type StationManifest } from './manifest';

export type PropId = Exclude<AssetId, 'shell' | 'signage'>;

export interface StationAssets {
  mode: 'manifest' | 'placeholder';
  /** null in placeholder mode (Placeholders.tsx draws the slabs). */
  shell: Object3D | null;
  signage: Object3D | null;
  /** Prototypes in the prop placement convention; place clones (shared geometry/materials). */
  props: Record<PropId, Object3D>;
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

/** Loads every level-0 glb listed in the manifest with one LoadingManager; progress by bytes, 0..1. */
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
    const bytes = new Map<AssetId, number>();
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

    Promise.all(
      ASSET_IDS.map(async (id) => {
        const gltf = await loader.loadAsync(manifest.urls[id], (e) => {
          bytes.set(id, e.loaded);
          report();
        });
        if (cancelled) disposeObject(gltf.scene);
        else loadedRoots.push(gltf.scene);
        return [id, gltf.scene] as const;
      }),
    )
      .then((entries) => {
        if (cancelled) return;
        const scenes = Object.fromEntries(entries) as unknown as Record<AssetId, Object3D>;
        const { shell, signage, ...props } = scenes;
        applyLightmaps(shell, scene.environment);
        setShadows(shell, false, true);
        setShadows(signage, false, false);
        for (const p of Object.values(props)) setShadows(p, true, true);
        const assets: StationAssets = { mode: 'manifest', shell, signage, props, anchors: readAnchors(shell) };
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
