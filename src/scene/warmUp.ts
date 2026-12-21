import { Group, HalfFloatType, InstancedMesh, WebGLRenderTarget, type Camera, type Material, type Mesh, type Object3D, type Scene, type Texture, type WebGLRenderer } from 'three';
import { meshPart } from './meshPart';

export const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

/** The scene is drawn into the effect composer's half-float buffers; a program for the screen would be another one. */
let target: WebGLRenderTarget | null = null;

/** Starts the shader programs of everything under `object`, shown or hidden. The browser compiles them beside the page. */
export function startPrograms(gl: WebGLRenderer, object: Object3D, camera: Camera, scene: Scene): void {
  target ??= new WebGLRenderTarget(1, 1, { type: HalfFloatType });
  const before = gl.getRenderTarget();
  gl.setRenderTarget(target);
  try {
    gl.compile(object, camera, scene);
  } finally {
    gl.setRenderTarget(before);
  }
}

/** Not in three's types: false while the browser still compiles the program. */
interface Program {
  isReady?(): boolean;
}

/** Waits for the started programs; drawing with one before that would hold the page until it is done. */
export async function programsReady(gl: WebGLRenderer, onProgress?: (done: number) => void): Promise<void> {
  for (;;) {
    const programs = (gl.info.programs ?? []) as unknown as Program[];
    const ready = programs.filter((p) => p.isReady?.() !== false).length;
    onProgress?.(programs.length === 0 ? 1 : ready / programs.length);
    if (ready === programs.length) return;
    await nextFrame();
  }
}

/** Sends the textures under `roots` to the GPU, one per frame, so that the frame that first shows them does not. */
export async function uploadTextures(gl: WebGLRenderer, roots: readonly Object3D[]): Promise<void> {
  const textures = new Set<Texture>();
  for (const root of roots) {
    root.traverse((o) => {
      for (const m of [(o as Mesh).material ?? []].flat() as Material[]) {
        for (const v of Object.values(m) as unknown[]) if ((v as Texture | null)?.isTexture && !(v as Texture).isRenderTargetTexture) textures.add(v as Texture);
      }
    });
  }
  for (const texture of textures) {
    gl.initTexture(texture);
    await nextFrame();
  }
}

/** Gets props that will be drawn as instances (furniture, crowd figures) onto the GPU before they join the scene. */
export async function prepare(gl: WebGLRenderer, roots: readonly Object3D[], camera: Camera, scene: Scene): Promise<void> {
  await uploadTextures(gl, roots);
  const group = new Group();
  for (const root of roots) {
    const { geometry, material } = meshPart(root);
    group.add(new InstancedMesh(geometry, material, 1));
  }
  startPrograms(gl, group, camera, scene);
  await programsReady(gl);
  for (const mesh of group.children) (mesh as InstancedMesh).dispose();
}
