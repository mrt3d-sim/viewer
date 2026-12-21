import { NoColorSpace, RepeatWrapping, type LoadingManager, type Texture, type WebGLRenderer } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

export function createGltfLoader(renderer: WebGLRenderer, manager: LoadingManager): GLTFLoader {
  // Without a transcoder path three names its own files by import.meta.url, so the build gives them hashed names.
  const ktx2 = new KTX2Loader(manager).detectSupport(renderer);
  return new GLTFLoader(manager).setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
}

/** A lightmap in a file of its own, set up as GLTFLoader does for one inside a glb. */
export async function parseLightmap(loader: GLTFLoader, data: ArrayBuffer): Promise<Texture> {
  const texture = await new Promise<Texture>((resolve, reject) => loader.ktx2Loader!.parse(data, resolve, reject));
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.channel = 1;
  texture.colorSpace = NoColorSpace;
  return texture;
}
