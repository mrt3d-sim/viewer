import type { LoadingManager, WebGLRenderer } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

/** Basis transcoder copied into public/basis/ by scripts/copy-decoders.ts (no CDN at runtime). */
export function transcoderPath(): string {
  return `${import.meta.env.BASE_URL}basis/`;
}

export function createGltfLoader(renderer: WebGLRenderer, manager: LoadingManager): GLTFLoader {
  const ktx2 = new KTX2Loader(manager).setTranscoderPath(transcoderPath()).detectSupport(renderer);
  return new GLTFLoader(manager).setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
}
